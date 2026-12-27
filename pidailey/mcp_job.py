"""Fixed idempotent remote launcher/status/cancel scripts.

The upstream terminal layer may retry requests. The exclusive attempt lock
prevents duplicate motion jobs, independent of upstream background registry.
No code here executes until a verified provider-permitted route is activated.
"""
import json
import math
import re
import shlex
import time


def command(code): return "python3 -I -c "+shlex.quote(code)


COMMON = """
import hashlib,json,os,pathlib,signal,subprocess,sys,time
root=pathlib.Path.cwd()
def need(ok):
 if not ok: raise RuntimeError('exact private render job proof mismatch')
def ticks(pid):
 try: return pathlib.Path('/proc/'+str(pid)+'/stat').read_text().rsplit(')',1)[1].split()[19]
 except (OSError,IndexError): return None
def load(name): return json.loads((root/name).read_text())
def write(name,value):
 tmp=root/(name+'.tmp');tmp.write_text(json.dumps(value,sort_keys=True));os.replace(tmp,root/name)
"""


def launch_script(attempt,render_script):
    child=COMMON+f"""
attempt={attempt!r}
started=time.time()
ok=False
try:
 exec({render_script!r},{{'__name__':'__main__'}})
 ok=True
finally:
 write('render-result.json',{{'attempt':attempt,'pid':os.getpid(),'success':ok,'finishedAt':time.time(),'startedAt':started}})
if not ok: sys.exit(1)
"""
    return COMMON+f"""
attempt={attempt!r}
try:
 fd=os.open(root/'launch.lock',os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600);os.close(fd)
except FileExistsError:
 value=load('launch.json');need(value['attempt']==attempt);print(json.dumps(value));sys.exit(0)
with open(root/'render.log','xb') as log:
 proc=subprocess.Popen([sys.executable,'-I','-c',{child!r}],cwd=root,stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
value={{'attempt':attempt,'pid':proc.pid,'ticks':ticks(proc.pid),'startedAt':time.time()}}
need(value['ticks'] is not None)
write('launch.json',value)
print(json.dumps(value))
"""


def status_script(attempt):
    return COMMON+f"""
a=load('launch.json');need(a['attempt']=={attempt!r})
live=ticks(a['pid'])==a['ticks']
if (root/'render-result.json').is_file():
 r=load('render-result.json');need(r['attempt']==a['attempt'] and r['pid']==a['pid'])
 print(json.dumps({{**a,'running':False,'success':r['success'],'finishedAt':r['finishedAt']}}))
else:
 need(live);print(json.dumps({{**a,'running':True}}))
"""


def cancel_script(attempt):
    return COMMON+f"""
a=load('launch.json');need(a['attempt']=={attempt!r})
if not (root/'render-result.json').is_file() and ticks(a['pid'])==a['ticks']:
 need(os.getpgid(a['pid'])==a['pid']);os.killpg(a['pid'],signal.SIGTERM)
print(json.dumps({{'attempt':a['attempt'],'cancelRequested':True}}))
"""


def file_script():
    return COMMON+"""
p=root/'raw.mp4';need(p.is_file() and not p.is_symlink())
size=p.stat().st_size;need(0<size<=512*1024*1024)
h=hashlib.sha256()
with p.open('rb') as f:
 for block in iter(lambda:f.read(1048576),b''):h.update(block)
need(p.stat().st_size==size)
print(json.dumps({'size':size,'sha256':h.hexdigest()}))
"""


def parsed(row):
    result=json.loads(row["stdout"])
    if not isinstance(result,dict): raise ValueError("invalid independent MCP job response")
    return result


def launch_proof(row,attempt):
    if (row.get("attempt")!=attempt or type(row.get("pid")) is not int or row["pid"]<=0
            or not isinstance(row.get("ticks"),str) or not re.fullmatch(r"[0-9]+",row["ticks"])
            or type(row.get("startedAt")) not in (int,float) or not math.isfinite(row["startedAt"])
            or abs(time.time()-row["startedAt"])>120):
        raise ValueError("fresh independent MCP launch proof unavailable")
    return {k:row[k] for k in ("attempt","pid","ticks","startedAt")}


def status_proof(row,launch):
    if any(row.get(k)!=v for k,v in launch.items()) or type(row.get("running")) is not bool:
        raise ValueError("independent MCP job identity changed")
    if row["running"]: return False
    end=row.get("finishedAt")
    if row.get("success") is not True or type(end) not in (int,float) or not math.isfinite(end) or end<launch["startedAt"]-2 or end>time.time()+5:
        raise ValueError("independent MCP render did not finish successfully")
    return True


def dependencies_script(deps,expected_runtime,expected_sha):
    """Fully check reviewed private dependency file manifest before transfer."""
    return f"""
import hashlib,json,os,pathlib,shutil,subprocess
base=pathlib.Path({deps!r})
def need(ok):
 if not ok: raise RuntimeError('private dependency or runtime proof unavailable')
def hash_file(path):
 h=hashlib.sha256()
 with path.open('rb') as f:
  for b in iter(lambda:f.read(1048576),b''):h.update(b)
 return h.hexdigest()
need(base.is_dir() and not base.is_symlink())
p=base/'dependency-manifest.json';need(p.is_file() and not p.is_symlink() and 0<p.stat().st_size<=4*1024*1024)
raw=p.read_bytes();need(hashlib.sha256(raw).hexdigest()=={expected_sha!r})
m=json.loads(raw);need(set(m)=={{'version','files'}} and m['version']==1 and isinstance(m['files'],list) and 0<len(m['files'])<=25000)
rows={{}};total=0
allowed=('skills/short/node_modules/','skills/short/assets/','codevideo/assets/.local/')
for row in m['files']:
 need(set(row)=={{'path','size','sha256'}})
 rel=row['path'];q=pathlib.PurePosixPath(rel)
 need(not q.is_absolute() and '..' not in q.parts and rel not in rows and (rel=='skills/short/package-lock.json' or rel.startswith(allowed)))
 need(type(row['size']) is int and 0<=row['size']<=512*1024*1024)
 total+=row['size'];need(total<=2*1024*1024*1024)
 f=base/rel;need(f.is_file() and not f.is_symlink() and f.resolve()==f and f.stat().st_size==row['size'] and hash_file(f)==row['sha256'])
 rows[rel]=row
actual={{'skills/short/package-lock.json'}}
for folder in allowed:
 target=base/folder;need(target.is_dir() and not target.is_symlink())
 for parent,dirs,files in os.walk(target):
  for d in dirs: need(not (pathlib.Path(parent)/d).is_symlink())
  for f in files:
   item=pathlib.Path(parent)/f;need(item.is_file() and not item.is_symlink());actual.add(item.relative_to(base).as_posix());need(len(actual)<=25000)
need(set(rows)==actual)
need('codevideo/assets/.local/OpenSans-ExtraBold.ttf' in rows)
need((base/'runtime-id').read_text().strip()=={expected_runtime!r})
v=tuple(map(int,subprocess.check_output(['node','-p','process.versions.node']).decode().strip().split('.')))
need(v>=(22,19,0) and all(shutil.which(x) for x in ('python3','node','ffmpeg','ffprobe')) and shutil.disk_usage('/content').free>1073741824)
print(json.dumps({{'runtime_identity':{expected_runtime!r},'deps_manifest_sha256':{expected_sha!r},'tools':True,'storage':True}}))
"""
