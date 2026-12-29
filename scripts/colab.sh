#!/usr/bin/env bash
# Colab render for legacy 09-render-qa or Short v7 03-production. Usage: bash scripts/colab.sh <run> <out_dir> <reviewed_revision>
set -euo pipefail
cd "$(dirname "$0")/.."
RUN="${1:?usage: colab.sh <run> <out_dir> <reviewed_revision>}"
[[ "$RUN" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$ ]] || { echo "invalid run ID"; exit 1; }
ROOT="${2:?provide verified managed output root}"
REV="${3:?provide exact reviewed revision}"
[[ "$REV" =~ ^[1-9][0-9]*$ ]] || { echo "invalid revision"; exit 1; }
[ -d "$ROOT" ] || { echo "managed root missing"; exit 1; }
# Check current pinned run evidence and assigned claim BEFORE any render or installs.
FORMAT_VERSION="$(python3 - "$RUN" "$REV" <<'CHECK'
import sys
from pathlib import Path
sys.path.insert(0, "scripts")
from workflow import Run
r=Run(Path.cwd(),sys.argv[1]).load()
short_v7=r.state.get("version")==7 and r.state.get("format")=="short"
s=r.steps["03-production" if short_v7 else "09-render-qa"]
if (r.state["revision"] != int(sys.argv[2]) or r.state.get("render_backend")!="colab"
    or r.state.get("format") not in ("short","video") or r.blockers(s)
    or not r.gate_approved(s) or r.st(s["id"]).get("state")!="claimed"
    or r.st(s["id"]).get("agent")!=s["agent"]):
    raise SystemExit("Colab render requires the exact approved revision and assigned claim")
if short_v7:
    import os
    sys.path.insert(0,str(Path.cwd()))
    from pidailey.short_runtime import verify_inputs
    verify_inputs(r,os.environ.get("PIDAILEY_SHORT_DRAFT_DIR"),os.environ.get("PIDAILEY_SHORT_NARRATION_PATH"),os.environ.get("PIDAILEY_SHORT_ALIGNMENT_PATH"),measured=False)
print("short-v7" if short_v7 else "legacy")
CHECK
)"
OUT="$ROOT/$RUN"
M="runs/$RUN/motion/motion.mjs"
if [[ "$FORMAT_VERSION" == short-v7 ]]; then
  # Explicit owner-supplied private, original motion source; never fetch remote code.
  M="${PIDAILEY_SHORT_MOTION_PATH:?provide original private motion file}"
  [[ -f "$M" && ! -L "$M" ]] || { echo "private motion file missing"; exit 1; }
  [[ -d "$OUT" && ! -L "$OUT" ]] || { echo "verified managed run folder required"; exit 1; }
  OUT="$OUT/render-v7-$REV"
  python3 - "$M" "$OUT" <<'PRIVATE'
from pathlib import Path
from pidailey.short_runtime import _private
import sys
_private(sys.argv[1],Path.cwd())
p=Path(sys.argv[2])
if p.resolve().is_relative_to(Path.cwd().resolve()) or p.parent.is_symlink():raise SystemExit("private output folder required")
PRIVATE
  [[ ! -e "$OUT" ]] || { echo "render output already exists; preserve it and review the current revision"; exit 1; }
else
  [ -f "$M" ] || { echo "missing $M (finish 08-motion first)"; exit 1; }
fi
mkdir -p "$OUT"

# Colab's Node and FFmpeg can be older than scripts/deps.json requires
if ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a==22&&b>=19)?0:1)' 2>/dev/null; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
  apt-get install -y nodejs >/dev/null
fi
F=ffmpeg-n8.1-latest-linux64-gpl-8.1
if [ ! -x "/opt/$F/bin/ffmpeg" ]; then
  curl -fsSL "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/$F.tar.xz" | tar -xJ -C /opt
fi
export PATH="/opt/$F/bin:$PATH"

bash scripts/fetch-assets.sh
python3 scripts/setup.py --profile production --install
python3 codevideo/assets/font.py
if [[ "$FORMAT_VERSION" == legacy ]]; then pip install -q gdown; fi

# Narration: V7 uses explicitly supplied verified private audio, never an opaque public registry locator.
if [[ "$FORMAT_VERSION" == short-v7 ]]; then
  NARRATION="$PIDAILEY_SHORT_NARRATION_PATH"
  python3 - "$RUN" <<'MEASURE'
import os,sys
from pathlib import Path
from scripts.workflow import Run
from pidailey.short_runtime import verify_inputs
verify_inputs(Run(Path.cwd(),sys.argv[1]).load(),os.environ["PIDAILEY_SHORT_DRAFT_DIR"],os.environ["PIDAILEY_SHORT_NARRATION_PATH"],os.environ["PIDAILEY_SHORT_ALIGNMENT_PATH"])
MEASURE
else
read -r URL SHA < <(python3 -c '
import json,sys
a=next(x for x in json.load(open(f"runs/{sys.argv[1]}/artifacts.json"))["artifacts"] if x["type"]=="narration" and x.get("verified"))
print(a["location"],a["sha256"])' "$RUN")
ID="$(sed -nE 's#.*/d/([^/]+).*#\1#p' <<<"$URL")"
gdown -q "${ID:-$URL}" -O "$OUT/narration.wav"
echo "$SHA  $OUT/narration.wav" | sha256sum -c -
NARRATION="$OUT/narration.wav"
fi

if [[ "$FORMAT_VERSION" == short-v7 ]]; then
  MOTION_SHA="$(sha256sum "$M" | cut -d' ' -f1)"
  HEAD="$(git rev-parse HEAD)"
  CURRENT="$(git ls-remote https://github.com/pidailey/workflow.git refs/heads/main | cut -f1)"
  [[ "$HEAD" == "$CURRENT" ]] || { echo "main changed before render; refresh"; exit 1; }
fi
rm -f "$OUT/evidence.txt"
node "$M" "$OUT/motion.mp4" "$NARRATION"
ffmpeg -y -loglevel error -i "$OUT/motion.mp4" -c:v copy -af loudnorm=I=-14:TP=-1.5 -ar 48000 -c:a aac -b:a 160k -movflags +faststart "$OUT/final.mp4"
if [[ "$FORMAT_VERSION" == legacy ]] && [ -s "runs/$RUN/music.txt" ]; then
  MUSIC="$(head -n1 "runs/$RUN/music.txt")"
  # The agent records only original or owner-provided authorized Drive media.
  MUSIC_ID="$(python3 -c 'from urllib.parse import urlparse;import re,sys
u=urlparse(sys.argv[1]);m=re.fullmatch(r"/file/d/([A-Za-z0-9_-]+)/view/?",u.path)
if u.scheme!="https" or u.hostname!="drive.google.com" or u.username or u.password or not m: raise SystemExit("Music must be authorized Drive media")
print(m.group(1))' "$MUSIC")"
  gdown -q "$MUSIC_ID" -O "$OUT/music"
  ffmpeg -y -loglevel error -i "$OUT/final.mp4" -stream_loop -1 -i "$OUT/music" -filter_complex "[0:a]asplit[v][k];[1:a]volume=0.25[m];[m][k]sidechaincompress=threshold=0.03:ratio=8[d];[v][d]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5[a]" -map 0:v -map "[a]" -c:v copy -ar 48000 -c:a aac -b:a 160k -movflags +faststart "$OUT/mixed.mp4"
  mv "$OUT/mixed.mp4" "$OUT/final.mp4"
fi
if [ -f "runs/$RUN/art/thumbnail.svg" ]; then
  FORMAT="$(python3 -c 'import json,sys;print(json.load(open(f"runs/{sys.argv[1]}/state.json"))["format"])' "$RUN")"
  node -e 'const {createCanvas,loadImage}=require("./skills/short/node_modules/@napi-rs/canvas");const fs=require("fs");const [w,h]=process.argv[3]==="video"?[1920,1080]:[1080,1920];loadImage(fs.readFileSync(process.argv[1])).then(i=>{const c=createCanvas(w,h);c.getContext("2d").drawImage(i,0,0,w,h);fs.writeFileSync(process.argv[2],c.toBuffer("image/png"))})' "runs/$RUN/art/thumbnail.svg" "$OUT/thumbnail.png" "$FORMAT"
fi
{
  sha256sum "$OUT/final.mp4"
  ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate:format=duration,size -of default=nw=1 "$OUT/final.mp4"
  ffmpeg -hide_banner -nostats -i "$OUT/final.mp4" -af ebur128=peak=true -f null - 2>&1 | sed -n '/Summary:/,$p'
} > "$OUT/evidence.txt"
if [[ "$FORMAT_VERSION" == short-v7 ]]; then
  [[ "$MOTION_SHA" == "$(sha256sum "$M" | cut -d' ' -f1)" ]] || { echo "motion source changed during render"; exit 1; }
  CURRENT="$(git ls-remote https://github.com/pidailey/workflow.git refs/heads/main | cut -f1)"
  [[ "$HEAD" == "$CURRENT" ]] || { echo "main changed during rendering; preserve output for new review"; exit 1; }
  python3 - "$RUN" "$OUT/final.mp4" "$REV" <<'VERIFY'
import os,sys,json
from scripts.short_contract import validate_final
from pidailey.short_runtime import verify_inputs
from scripts.workflow import Run
from pathlib import Path
r=Run(Path.cwd(),sys.argv[1]).load()
s=r.step("03-production")
if (r.state["revision"]!=int(sys.argv[3]) or r.state.get("render_backend")!="colab" or not r.gate_approved(s) or r.st(s["id"]).get("state")!="claimed" or r.st(s["id"]).get("agent")!=s["agent"] or r.blockers(s)):
    raise SystemExit("Current approved production claim required for final verification")
d,a,t=(os.environ[k] for k in ("PIDAILEY_SHORT_DRAFT_DIR","PIDAILEY_SHORT_NARRATION_PATH","PIDAILEY_SHORT_ALIGNMENT_PATH"))
verify_inputs(r,d,a,t)
print(json.dumps(validate_final(d,a,sys.argv[2],t)))
VERIFY
fi
cat "$OUT/evidence.txt"
