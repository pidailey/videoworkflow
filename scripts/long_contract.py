"""Long-form v8 private, local-only artifact checks. Measurements do not prove
creative quality, factual truth, performer identity, or that a tool/person ran.
Actual audio-derived alignment and separate listening/playback attestations are
required; the controller authenticates the assigned agents and owner approvals.
"""
from __future__ import annotations

from array import array
from fractions import Fraction
import math
from pathlib import Path
import re
import subprocess
import sys

try:
    from . import short_contract as sc
except ImportError:
    import short_contract as sc

MAX_SECONDS = 1500
MAX_TEXT = 8 * 1024**2
MAX_AUDIO = 2 * 1024**3
MAX_VIDEO = 16 * 1024**3
DRAFT_FILES = ('script.md', 'chapters.json', 'voice-direction.md', 'beat-sheet.json', 'gemini-prompt.md')
CHAPTER_FIELDS = ('id','title','objective','start_seconds','end_seconds','pause_allowance_seconds','word_budget','scene_ids','source_refs')
TAKE_FIELDS = ('chapter_id','part','revision','file','sha256','spoken_text','actual_duration_seconds','voice_settings','limitations')
STRICT_RULES = tuple(r for r in sc.STRICT_RULES if '30–45' not in r) + (
    'Calibrate the first accepted passage before continuing with the same original voice settings.',
    'Maintain continuity across chapters and use preceding and following lines as context only; do not repeat them.',
    'Number chapter, part and take revision in the filename, for example C03-P02-v01.wav.',
    'Split at a complete thought if generation is limited, never omit words or repeat context.',
    'Never exceed 1500 seconds in the complete export; request an approved script revision if needed.',
)
LongContractError = sc.ShortContractError
check = sc._check

# Pure schema checks reuse existing deterministic units and safe bounded reads,
# without changing or weakening Short-v7 behavior.
def _text(x, limit=100000, empty=False):
    return sc._text(x, length=limit, empty=empty, placeholders=True) and not re.search(r'\b(?:TODO|TBD|PLACEHOLDER)\b|\{\{[^}]+\}\}|\[(?:insert|fill|placeholder)[^\]]*\]',x)


def _read_json(path):
    raw=sc._read(path,MAX_TEXT)
    return raw,sc._json(raw)


def _spoken(text):
    return _text(text) and bool(sc.speech_units(text)) and not re.search(r'(?m)^\s*(?:#{1,6}\s|[-*]\s|\d+[.)]\s|```)|[\[\]<>]',text)


def _id(value, pattern):
    return isinstance(value,str) and bool(re.fullmatch(pattern,value))


def _same(a,b):
    return sc._canonical(a)==sc._canonical(b)


def _close(a,b,tol=1e-6):
    return sc._number(a,0,86400) and abs(a-b)<=tol


def _draft(directory):
    directory=Path(directory)
    check(directory.is_dir() and not directory.is_symlink(),'Private long-form draft directory required.')
    raw={n:sc._read(directory/n,MAX_TEXT) for n in DRAFT_FILES}
    ch=sc._json(raw['chapters.json']);bs=sc._json(raw['beat-sheet.json'])
    common=('schema','language','target_duration_seconds','maximum_duration_seconds','timing_status')
    for value, extra in ((ch,('chapters',)),(bs,('word_count','beats'))):
        check(sc._keys(value,common+extra) and type(value['schema']) is int and value['schema']==1 and value['timing_status']=='estimated'
              and value['maximum_duration_seconds']==MAX_SECONDS and sc._number(value['target_duration_seconds'],.001,MAX_SECONDS)
              and sc._language(value['language']),'Long draft must have estimated timings, language and a hard 1500-second limit.')
    check(all(ch[k]==bs[k] for k in common),'Chapter and beat draft settings differ.')
    chapters=ch['chapters'];beats=bs['beats'];check(isinstance(chapters,list) and 0<len(chapters)<=999 and isinstance(beats,list) and 0<len(beats)<=10000,'Missing chapter or beat entries.')
    # Heading itself is never narrated. All other text is approved spoken material.
    text=sc._utf8(raw['script.md']).strip();heads=list(re.finditer(r'(?m)^##[ \t]+(C[0-9]{2,3})[ \t]*\r?$',text))
    check(heads and not text[:heads[0].start()].strip() and [x.group(1) for x in heads]==[c.get('id') if isinstance(c,dict) else None for c in chapters], 'Script chapter headings must match exact chapter IDs and order.')
    speech={h.group(1):text[h.end():heads[i+1].start() if i+1<len(heads) else len(text)].strip() for i,h in enumerate(heads)}
    check(all(_spoken(x) for x in speech.values()),'Script may contain only spoken narration beneath each chapter heading.')
    script='\n'.join(speech.values());units=sc.speech_units(script)
    check(sc._whole(bs['word_count'],1,100000) and bs['word_count']==len(units),'Beat-sheet word budget differs from narration.')
    ci={};last=0.
    for c in chapters:
        check(sc._keys(c,CHAPTER_FIELDS) and _id(c['id'],r'C\d{2,3}') and c['id'] not in ci
              and all(_text(c[k],4000) for k in ('title','objective')) and _close(c['start_seconds'],last)
              and sc._number(c['end_seconds'],0,MAX_SECONDS) and c['end_seconds']>last
              and sc._number(c['pause_allowance_seconds'],0,c['end_seconds']-last) and c['pause_allowance_seconds']<c['end_seconds']-last
              and sc._whole(c['word_budget'],1,100000) and c['word_budget']==len(sc.speech_units(speech[c['id']]))
              and isinstance(c['scene_ids'],list) and 0<len(c['scene_ids'])<=1000 and len(set(c['scene_ids']))==len(c['scene_ids'])
              and all(_id(x,re.escape(c['id'])+r'-S\d{2,3}') for x in c['scene_ids']) and isinstance(c['source_refs'],list)
              and all(_text(x,2000) for x in c['source_refs']),'Chapter IDs, budgets, source references or contiguous estimates are invalid.')
        last=c['end_seconds'];ci[c['id']]=c
    check(last<=MAX_SECONDS,'Estimated complete runtime exceeds 1500 seconds.')
    normalized=[];seen=set();end=0.;bychapter={k:[] for k in ci}
    for b in beats:
        check(sc._keys(b,sc.BEAT_FIELDS|{'chapter_id','scene_id'}) and b['chapter_id'] in ci and b['scene_id'] in ci[b['chapter_id']]['scene_ids']
              and _id(b['id'],re.escape(b['scene_id'])+r'-B\d{2,4}') and b['id'] not in seen and _close(b['start_seconds'],end)
              and sc._number(b['end_seconds'],0,MAX_SECONDS) and b['end_seconds']>end and b['start_seconds']>=ci[b['chapter_id']]['start_seconds']-1e-6
              and b['end_seconds']<=ci[b['chapter_id']]['end_seconds']+1e-6,'Beat must identify one exact chapter/scene and contiguous estimated range.')
        check(_spoken(b['spoken_text']) and all(_text(b[k]) for k in ('narrative_function','emotion','pitch_direction','loudness_direction','delivery','transition_to_next_beat')),'Beat directions or speech are incomplete.')
        words=sc.speech_units(b['spoken_text']);seconds=b['end_seconds']-b['start_seconds']
        check(sc._number(b['target_wpm'],1,2000) and sc._number(b['energy_1_to_10'],1,10)
              and sc._strings(b['emphasized_words']) and all(sc._span(sc.speech_units(x),words) for x in b['emphasized_words'])
              and sc._strings(b['pronunciation_notes']) and sc._whole(b['pause_before_ms'],0,1500000) and sc._whole(b['pause_after_ms'],0,1500000)
              and (b['pause_before_ms']+b['pause_after_ms'])/1000<seconds and sc._labeled(b['evidence_basis'])
              and isinstance(b['visual_sync_cues'],list) and len(b['visual_sync_cues'])<=1000,'Beat performance metadata is invalid.')
        budget=b['target_wpm']*(seconds-(b['pause_before_ms']+b['pause_after_ms'])/1000)/60
        check(abs(budget-len(words))<=max(1,len(words)*.20),'Beat speaking budget and rate disagree.')
        seen.add(b['id']);end=b['end_seconds'];b={**b,'cues':[sc._visual_cue(b,x) for x in b['visual_sync_cues']]};normalized.append(b);bychapter[b['chapter_id']].append(b)
    check(_close(end,last),'Beats do not cover the estimated chapter budget.')
    for c in chapters:
        group=bychapter[c['id']]
        check(bool(group) and _close(group[0]['start_seconds'],c['start_seconds']) and _close(group[-1]['end_seconds'],c['end_seconds'])
              and list(dict.fromkeys(b['scene_id'] for b in group))==c['scene_ids']
              and sum((b['pause_before_ms']+b['pause_after_ms'])/1000 for b in group)<=c['pause_allowance_seconds']+1e-6
              and sc._flat(' '.join(b['spoken_text'] for b in group))==sc._flat(speech[c['id']]),'Beat text, scene order or pause budget differs from approved chapter.')
    check(sc._flat(' '.join(b['spoken_text'] for b in normalized))==sc._flat(script),'Beat order differs from complete approved script.')
    files={k:sc._sha(v) for k,v in raw.items()};proof={'schema':1,'draft_sha256':sc._sha(sc._canonical(files)),'files':files,'language':ch['language'],'word_count':len(units),'chapter_count':len(chapters),'beat_count':len(beats),'target_duration_seconds':ch['target_duration_seconds'],'estimated_duration_seconds':last,'timing_status':'estimated'}
    direction=sc._sections(sc._utf8(raw['voice-direction.md']),sc.DIRECTION_SECTIONS);sc._timing_spec(direction['TIMING'],proof)
    check(sc._labeled(direction['EVIDENCE AND ADAPTATIONS']),'Reference findings must have explicit evidence labels.')
    prompt=sc._sections(sc._utf8(raw['gemini-prompt.md']),sc.PROMPT_SECTIONS);sc._timing_spec(prompt['PRODUCTION SPECIFICATIONS'],proof)
    check(sc._flat(prompt['APPROVED SCRIPT'])==sc._flat(script),'Gemini prompt spoken text differs from approved text.')
    check(all(sc._flat(r).casefold() in sc._flat(prompt['STRICT GENERATION RULES']).casefold() for r in STRICT_RULES),'Gemini prompt needs all original voice, calibration, continuity and no-padding restrictions.')
    check(all(b['id'] in prompt['SENTENCE-BY-SENTENCE DELIVERY'] for b in normalized),'Gemini prompt lacks chapter-specific beat directions.')
    check(all(x in prompt['OUTPUT'].casefold() for x in ('actual','wav','pcm','duration','metadata','limitations','chapter','part','revision','manifest','native')),'Gemini prompt missing numbered native output metadata.')
    return proof,script,units,chapters,speech,normalized


def validate_draft(directory):
    return _draft(directory)[0]


# Local-only protocol/format allowlisting; no network or shell execution.
_FORMATS={'.wav':'wav','.flac':'flac','.mp3':'mp3','.m4a':'mov','.aac':'aac','.ogg':'ogg','.opus':'ogg','.mp4':'mov','.mov':'mov','.mkv':'matroska','.webm':'matroska'}


def _run(argv,timeout):
    try:
        out=subprocess.run(argv,capture_output=True,check=True,timeout=timeout)
        check(not out.stderr,'Media decoder reported errors.')
        return out.stdout
    except (OSError,subprocess.SubprocessError):
        raise LongContractError('Actual local media could not be measured or decoded.') from None


def _probe(path,maximum=MAX_SECONDS,minimum=.001,cap=MAX_VIDEO):
    p=Path(path);check(p.suffix.lower() in _FORMATS,'Unsupported local media container.')
    digest=sc._digest_file(p,cap);p=p.resolve();fmt=_FORMATS[p.suffix.lower()]
    data=sc._json(_run(['ffprobe','-v','error','-protocol_whitelist','file,pipe','-format_whitelist',fmt,'-show_streams','-show_format','-of','json',str(p)],90))
    try: duration=float(data['format']['duration'])
    except (KeyError,TypeError,ValueError):raise LongContractError('Missing actual media duration.') from None
    check(sc._number(duration,minimum,maximum),'Actual encoded duration exceeds the supported timing range.')
    return p,digest,data,round(duration,6),fmt


def _decode_audio(p,fmt,duration,stream='0:a:0',allow_silence=False):
    # Bounded 16k mono diagnostic pass for long durations. Native metadata is
    # measured separately; native clipping is checked with FFmpeg astats below.
    out=_run(['ffmpeg','-nostdin','-v','error','-xerror','-protocol_whitelist','file,pipe','-format_whitelist',fmt,'-i',str(p),'-map',stream,'-t',str(duration+.5),'-ac','1','-ar','16000','-c:a','pcm_f32le','-f','f32le','-'],max(90,int(duration*2)))
    pcm=array('f');check(len(out)%4==0 and bool(out),'Audio track has no readable samples.');pcm.frombytes(out)
    if sys.byteorder!='little':pcm.byteswap()
    decoded=len(pcm)/16000
    check(abs(decoded-duration)<=.25,'Audio track does not cover measured media duration.')
    check(all(math.isfinite(x) for x in pcm),'Decoded audio contains non-finite samples.')
    peak=max(abs(x) for x in pcm);rms=math.sqrt(math.fsum(x*x for x in pcm)/len(pcm))
    check(allow_silence or rms>10**(-45/20),'Audio is entirely silent or extremely quiet.')
    # Detect clipping at native rate/channel count, not merely a downmix.
    if not allow_silence:
        try:
            astats=subprocess.run(['ffmpeg','-nostdin','-hide_banner','-v','info','-xerror','-protocol_whitelist','file,pipe','-format_whitelist',fmt,'-i',str(p),'-map',stream,'-vn','-af','astats=metadata=0:reset=0','-f','null','-'],capture_output=True,check=True,timeout=max(90,int(duration*2))).stderr.decode('utf-8','replace')
        except (OSError,subprocess.SubprocessError):raise LongContractError('Native audio samples could not be verified.') from None
        levels=re.findall(r'Peak level dB:\s*([-+]?\d+(?:\.\d+)?|-inf)',astats)
        check(bool(levels) and all(float(v)<-.00025 for v in levels),'Native audio is clipped or near full scale.')
    quiet=[];block=800;threshold=10**(-45/10)
    for i in range(0,len(pcm),block):
        part=pcm[i:i+block];quiet.append(math.fsum(x*x for x in part)/len(part)<threshold)
    lead=next((i for i,v in enumerate(quiet) if not v),len(quiet))*.05
    tail=next((i for i,v in enumerate(reversed(quiet)) if not v),len(quiet))*.05
    return {'decoded_peak_dbfs':sc._dbfs(peak),'decoded_rms_dbfs':sc._dbfs(rms),'leading_silence_seconds':round(min(lead,decoded),6),'trailing_silence_seconds':round(min(tail,decoded),6),'silence_seconds':round(min(sum(quiet)*.05,decoded),6)}


def _audio(path):
    p,sha,data,duration,fmt=_probe(path,cap=MAX_AUDIO);streams=data.get('streams',[])
    check(p.suffix.lower() in sc.AUDIO_SUFFIXES and len(streams)==1 and streams[0].get('codec_type')=='audio','Actual single narration audio stream required.')
    s=streams[0]
    try:rate=int(s['sample_rate']);channels=s['channels'];codec=s['codec_name']
    except (KeyError,ValueError,TypeError):raise LongContractError('Missing audio format.') from None
    check(sc._whole(rate,8000,192000) and sc._whole(channels,1,2) and _id(codec,r'[a-z0-9_]{1,64}'),'Invalid audio format.')
    metrics=_decode_audio(p,fmt,duration)
    check(metrics['silence_seconds']<duration*.85,'Audio contains excessive measured silence.')
    check(sc._digest_file(p,MAX_AUDIO)==sha,'Audio changed during measurement.')
    return {'audio_sha256':sha,'actual_duration_seconds':duration,'sample_rate_hz':rate,'channels':channels,'codec':codec,**metrics}


def _takes(directory,takes_dir,manifest_path,draft_data=None):
    d=draft_data or _draft(directory);proof,_,_,chapters,speech,_=d
    raw,m=_read_json(manifest_path);check(sc._keys(m,('schema','draft_sha256','script_sha256','calibration','takes')) and type(m['schema']) is int and m['schema']==1 and m['draft_sha256']==proof['draft_sha256'] and m['script_sha256']==proof['files']['script.md'] and isinstance(m['takes'],list) and 0<len(m['takes'])<=5000,'Take manifest must bind exact approved draft.')
    takes_dir=Path(takes_dir);check(takes_dir.is_dir() and not takes_dir.is_symlink(),'Private completed takes directory required.')
    grouped={c['id']:[] for c in chapters};measured=[];seen=set()
    for t in m['takes']:
        check(sc._keys(t,TAKE_FIELDS) and t['chapter_id'] in grouped and sc._whole(t['part'],1,999) and sc._whole(t['revision'],1,999)
              and isinstance(t['file'],str) and t['file'].startswith(f"{t['chapter_id']}-P{t['part']:02d}-v{t['revision']:02d}.")
              and re.fullmatch(r'C\d{2,3}-P\d{2,3}-v\d{2,3}\.(?:wav|flac|m4a|mp3|aac|ogg|opus)',t['file']) and t['file'] not in seen
              and t['part']==len(grouped[t['chapter_id']])+1 and _spoken(t['spoken_text']) and sc._hex(t['sha256'])
              and (isinstance(t['voice_settings'],dict) and bool(t['voice_settings']) or _text(t['voice_settings'],4000))
              and _text(t['limitations'],4000),'Numbered take identity, accepted text or voice notes are invalid.')
        a=_audio(takes_dir/t['file']);check(a['audio_sha256']==t['sha256'] and _close(t['actual_duration_seconds'],a['actual_duration_seconds']),'Take file digest or measured duration differs.')
        seen.add(t['file']);grouped[t['chapter_id']].append(t);measured.append(a)
    expected=[t for c in chapters for t in grouped[c['id']]]
    check(expected==m['takes'],'Chapter/part order in manifest is invalid.')
    for c in chapters:
        check(grouped[c['id']] and sc._flat(' '.join(t['spoken_text'] for t in grouped[c['id']]))==sc._flat(speech[c['id']]),'Takes do not reconstruct approved chapter narration exactly.')
    cal=m['calibration'];check(sc._keys(cal,('label','file','accepted','notes')) and cal['label']=='OBSERVED' and cal['accepted'] is True and cal['file']==m['takes'][0]['file'] and _text(cal['notes']),'Observed accepted first-take calibration is required.')
    total=round(sum(a['actual_duration_seconds'] for a in measured),6);check(total<=MAX_SECONDS,'Accepted actual takes already exceed complete 1500-second budget.')
    return {'schema':1,'draft_sha256':proof['draft_sha256'],'script_sha256':proof['files']['script.md'],'takes_manifest_sha256':sc._sha(raw),'take_count':len(measured),'chapter_count':len(chapters),'actual_total_duration_seconds':total,'take_sha256s':[a['audio_sha256'] for a in measured]},m['takes'],measured


def validate_takes(directory,takes_dir,manifest_path):
    return _takes(directory,takes_dir,manifest_path)[0]


def _words(words,units,duration):
    check(isinstance(words,list) and len(words)==len(units),'Actual aligned word count differs from approved script.')
    last=0.
    for row,unit in zip(words,units):
        check(sc._keys(row,('word','start','end')) and _text(row['word'],500) and sc.speech_units(row['word'])==[unit]
              and sc._number(row['start'],last,duration) and sc._number(row['end'],row['start'],duration) and row['end']>row['start'],'Audio-derived word alignment is missing, substituted, unordered or overlapping.')
        last=row['end']
    check(words and words[0]['start']<=1.0 and duration-last<=1.5,'Actual speech alignment does not cover clean narration master.')
    return words


def _review_voice(review,audio_sha,takes,chapters):
    fields=('label','audio_sha256','reviewed_entire_audio','verbatim_script','pronunciation','natural_delivery','consistent_original_voice','no_contamination','no_time_manipulation','joins_reviewed','notes','take_reviews','chapter_reviews')
    check(sc._keys(review,fields) and review['label']=='OBSERVED' and review['audio_sha256']==audio_sha and all(review[k] is True for k in fields[2:10]) and _text(review['notes']),'Observed full actual master listening and joins check is required.')
    for key,ids in (('take_reviews',[t['file'] for t in takes]),('chapter_reviews',[c['id'] for c in chapters])):
        rows=review[key];check(isinstance(rows,list) and len(rows)==len(ids) and all(sc._keys(r,('id','label','notes')) and r['id']==i and r['label']=='OBSERVED' and _text(r['notes']) for r,i in zip(rows,ids)),'Listening findings must cover every accepted take and chapter.')


def _derived(script,beats,chapters,speech,words,duration):
    data=sc._derived(script,beats,words,duration);rows=[];n=0
    for c in chapters:
        count=len(sc.speech_units(speech[c['id']]));r=sc._range(words,n,n+count)
        rows.append({'id':c['id'],**r,'word_count':count,'estimated_start_seconds':c['start_seconds'],'estimated_end_seconds':c['end_seconds']});n+=count
    return {'chapters':rows,**data}


def build_alignment(directory,takes_dir,manifest_path,master_audio_path,words,*,method,listening_review):
    """Derive private ranges only from supplied actual local ASR/forced aligner words.
    Caller supplies actual observed listening; estimates and synthesis are not allowed.
    """
    d=_draft(directory);draft,script,units,chapters,speech,beats=d;tp,takes,_=_takes(directory,takes_dir,manifest_path,d);a=_audio(master_audio_path)
    check(_text(method,400) and method.strip().lower() not in ('estimated','manual guess','expected','synthetic'),'Name the actual local alignment method.')
    _words(words,units,a['actual_duration_seconds']);_review_voice(listening_review,a['audio_sha256'],takes,chapters)
    return {'schema':1,'draft_sha256':draft['draft_sha256'],'script_sha256':draft['files']['script.md'],'takes_manifest_sha256':tp['takes_manifest_sha256'],'audio_sha256':a['audio_sha256'],'timing_status':'measured','actual_duration_seconds':a['actual_duration_seconds'],'measurement':{'label':'MEASURED','method':method},'words':words,**_derived(script,beats,chapters,speech,words,a['actual_duration_seconds']),'listening_review':listening_review}


def _voice(directory,takes_dir,manifest_path,master_audio_path,alignment_path):
    d=_draft(directory);draft,script,units,chapters,speech,beats=d;tp,takes,measured=_takes(directory,takes_dir,manifest_path,d);a=_audio(master_audio_path)
    duration=a['actual_duration_seconds'];raw,align=_read_json(alignment_path)
    fields=('schema','draft_sha256','script_sha256','takes_manifest_sha256','audio_sha256','timing_status','actual_duration_seconds','measurement','words','listening_review','chapters','sentences','beats','pauses','captions','actions')
    check(sc._keys(align,fields) and type(align['schema']) is int and align['schema']==1 and align['timing_status']=='measured'
          and all(align[k]==tp[k] for k in ('draft_sha256','script_sha256','takes_manifest_sha256')) and align['audio_sha256']==a['audio_sha256'] and _close(align['actual_duration_seconds'],duration)
          and sc._keys(align['measurement'],('label','method')) and align['measurement']['label']=='MEASURED' and _text(align['measurement']['method'],400)
          and align['measurement']['method'].strip().lower() not in ('estimated','manual guess','expected','synthetic'),'Actual master alignment must bind approved text and measured master/take bytes.')
    # Master can contain real editorial pauses, but cannot omit takes or be
    # shortened through a blanket speed-up. Check actual per-take spoken
    # ranges, excluding measured quiet edges once; the independent listener
    # still checks voice continuity, words, joins, and genuine performance.
    margin=max(.25,.25*len(takes))
    check(tp['actual_total_duration_seconds']-margin<=duration<=tp['actual_total_duration_seconds']+sum(c['pause_allowance_seconds'] for c in chapters)+margin,
          'Master duration differs from accepted takes and planned pause allowances; reapprove affected passages instead of padding or accelerating.')
    words=_words(align['words'],units,duration);_review_voice(align['listening_review'],a['audio_sha256'],takes,chapters)
    at=0
    for t,m in zip(takes,measured):
        count=len(sc.speech_units(t['spoken_text']));r=sc._range(words,at,at+count);at+=count
        measured_span=m['actual_duration_seconds']-m['leading_silence_seconds']-m['trailing_silence_seconds']
        check(abs((r['end_seconds']-r['start_seconds'])-measured_span)<=max(.5,.015*m['actual_duration_seconds']),
              'Master spoken span differs from its measured accepted take; the passage may have been changed or compressed.')
    derived=_derived(script,beats,chapters,speech,words,duration)
    check(all(_same(align[k],v) for k,v in derived.items()),'Master chapter/beat/caption/action timing does not match actual aligned speech.')
    return {**tp,**a,'alignment_sha256':sc._sha(raw),'word_count':len(words),'beat_count':len(beats),'alignment_status':'audio-derived','audio_review':'attested','timing_status':'measured'},align


def validate_voice(directory,takes_dir,manifest_path,master_audio_path,alignment_path):
    return _voice(directory,takes_dir,manifest_path,master_audio_path,alignment_path)[0]


def _video(path,width,height,minimum,maximum,*,audio_optional=False):
    p,sha,data,duration,fmt=_probe(path,maximum,minimum);streams=data.get('streams',[]);v=[x for x in streams if x.get('codec_type')=='video'];a=[x for x in streams if x.get('codec_type')=='audio']
    check(p.suffix.lower()=='.mp4' and len(v)==1 and (len(a)==1 or audio_optional and len(a)==0) and len(streams)==len(v)+len(a) and 'mp4' in data.get('format',{}).get('format_name','').split(','),'Final export must be an actual MP4 with one video and one audio stream.')
    v=v[0];audio=a[0] if a else {};rotation=[v.get('tags',{}).get('rotate','0')]+[s.get('rotation',0) for s in v.get('side_data_list',[])]
    check((v.get('width'),v.get('height'))==(width,height) and v.get('sample_aspect_ratio') in (None,'N/A','1:1') and all(str(r) in ('0','0.0') for r in rotation),'Final encoded dimensions, aspect ratio or orientation is wrong.')
    try:fps=Fraction(v['r_frame_rate']);avg=Fraction(v['avg_frame_rate'])
    except (KeyError,ValueError,ZeroDivisionError):raise LongContractError('Actual frame rate is missing.') from None
    check(0<fps<=120 and abs(float(avg-fps))<.05,'Final video frame rate is inconsistent.')
    # Decode every frame; inspect actual per-frame times, not simply declared FPS.
    frames=sc._json(_run(['ffprobe','-v','error','-protocol_whitelist','file,pipe','-format_whitelist',fmt,'-select_streams','v:0','-show_frames','-show_entries','frame=best_effort_timestamp_time','-of','json',str(p)],max(120,int(duration*4)))).get('frames',[])
    check(isinstance(frames,list) and 0<len(frames)<=int(maximum*120)+120,'Video has no readable frame timeline.')
    try:times=[float(x['best_effort_timestamp_time']) for x in frames]
    except (KeyError,TypeError,ValueError):raise LongContractError('Actual frame timing is unavailable.') from None
    step=1/float(fps);check(abs(times[0])<max(.10,step) and all(math.isfinite(t) and abs(t-(times[0]+i*step))<=max(.0001,step*.035) for i,t in enumerate(times)) and abs(times[-1]+step-duration)<=max(.25,step*2),'Actual frame timestamps are inconsistent or incomplete.')
    check(minimum-1e-6<=times[-1]+step<=maximum+1e-6,'Actual frame timeline violates the encoded duration limit.')
    for stream in streams:
        if stream.get('duration') not in (None,'N/A'):
            try: stream_duration=float(stream['duration'])
            except (ValueError,TypeError):raise LongContractError('Invalid actual stream duration.') from None
            check(sc._number(stream_duration,0,maximum+1e-6),'Encoded media stream exceeds the hard duration bound.')
    if a:_decode_audio(p,fmt,duration,allow_silence=audio_optional)
    check(sc._digest_file(p,MAX_VIDEO)==sha,'Final video changed during verification.')
    codecs=(v.get('codec_name'),audio.get('codec_name','none'));check(all(_id(c,r'[a-z0-9_]{1,64}') for c in codecs),'Missing actual export codec metadata.')
    return {'video_sha256':sha,'width':width,'height':height,'frame_rate':str(fps),'actual_video_duration_seconds':duration,'video_codec':codecs[0],'video_audio_codec':codecs[1],'technical_timing_status':'measured'}


def _srt_time(s):
    check(bool(re.fullmatch(r'\d{2}:\d{2}:\d{2},\d{3}',s)),'Invalid SRT timestamp.')
    h,m,sec,ms=map(int,re.split('[:,]',s));check(m<60 and sec<60,'SRT timestamp is invalid.');return h*3600+m*60+sec+ms/1000


def _captions(path,alignment,duration):
    raw=sc._read(path,MAX_TEXT);s=sc._utf8(raw).strip();blocks=re.split(r'\r?\n\s*\r?\n',s);words=alignment['words'];n=0;last=0.;text_parts=[]
    for index,block in enumerate(blocks,1):
        rows=block.splitlines();check(len(rows)>=3 and rows[0].strip()==str(index) and ' --> ' in rows[1],'Captions need numbered, timecoded SRT entries.');left,right=rows[1].split(' --> ',1);start,end=_srt_time(left),_srt_time(right);unit=sc.speech_units(' '.join(rows[2:]));check(unit and n+len(unit)<=len(words) and unit==[u for w in words[n:n+len(unit)] for u in sc.speech_units(w['word'])],'Caption wording differs from actual approved narration.')
        check(start>=last and end>start and end<=duration+.001 and abs(start-words[n]['start'])<=.25 and end>=words[n+len(unit)-1]['end']-.15 and end<=words[n+len(unit)-1]['end']+.75,'SRT timing drifts from measured spoken words.');last=end;n+=len(unit);text_parts.append(' '.join(rows[2:]))
    check(n==len(words),'Caption file omits approved spoken words.')
    # Word matching ignores punctuation/case for ASR; captions must preserve
    # original script spelling/case/punctuation while permitting line wrap.
    check(re.sub(r'\s+','',' '.join(text_parts))==re.sub(r'\s+','',' '.join(r['text'] for r in alignment['sentences'])),'Caption spelling or punctuation differs from approved script.')
    return sc._sha(raw)


def _chapter_times(path,alignment,duration,video_sha):
    raw,value=_read_json(path);check(sc._keys(value,('schema','video_sha256','chapters')) and type(value['schema']) is int and value['schema']==1 and value['video_sha256']==video_sha and isinstance(value['chapters'],list) and len(value['chapters'])==len(alignment['chapters']),'Final chapter timing must bind actual video.')
    last=0.
    for i,(c,a) in enumerate(zip(value['chapters'],alignment['chapters'])):
        check(sc._keys(c,('id','start_seconds','end_seconds')) and c['id']==a['id'] and _close(c['start_seconds'],last) and sc._number(c['end_seconds'],last,duration) and c['end_seconds']>last and c['start_seconds']<=a['start_seconds']+.01 and c['end_seconds']>=a['end_seconds']-.01,'Final chapter ranges must cover actual narration within encoded timeline.');last=c['end_seconds']
    check(_close(last,duration),'Final chapters do not cover entire encoded export including credits/tail.')
    return sc._sha(raw)


QA_FIELDS=('label','video_sha256','audio_sha256','captions_sha256','chapter_times_sha256','reviewed_entire_video','speech_intelligible','opening_and_ending','chapter_joins','caption_sync','verbatim_narration','no_time_manipulation','narration_aligned_to_master','visual_continuity','no_missing_assets_or_black_frames','factual_accuracy','promise_and_payoff','rights_verified','notes','chapter_reviews')


def _qa(path,final,alignment):
    raw,q=_read_json(path);check(sc._keys(q,QA_FIELDS) and q['label']=='OBSERVED' and all(q[k]==final[k] for k in QA_FIELDS[1:5]) and all(q[k] is True for k in QA_FIELDS[5:-2]) and _text(q['notes']),'Observed entire final export QA with exact digest binding required.')
    rows=q['chapter_reviews'];check(isinstance(rows,list) and len(rows)==len(alignment['chapters']) and all(sc._keys(r,('id','label','notes')) and r['id']==a['id'] and r['label']=='OBSERVED' and _text(r['notes']) for r,a in zip(rows,alignment['chapters'])),'Final QA must cover every chapter.')
    return sc._sha(raw),q


def validate_final(directory,takes_dir,manifest_path,master_audio_path,alignment_path,video_path,qa_path,captions_path,chapter_times_path):
    voice,alignment=_voice(directory,takes_dir,manifest_path,master_audio_path,alignment_path);v=_video(video_path,1920,1080,.001,MAX_SECONDS)
    duration=v['actual_video_duration_seconds'];check(duration+.25>=voice['actual_duration_seconds'],'Final export omits or compresses approved narration.')
    final={**voice,**v,'captions_sha256':_captions(captions_path,alignment,duration),'chapter_times_sha256':_chapter_times(chapter_times_path,alignment,duration,v['video_sha256'])}
    digest,_=_qa(qa_path,final,alignment)
    return {**final,'qa_sha256':digest,'visual_playback_review':'attested'}


def validate_observed_review(directory,takes_dir,manifest_path,master_audio_path,alignment_path,video_path,qa_path,captions_path,chapter_times_path,review_path):
    final=validate_final(directory,takes_dir,manifest_path,master_audio_path,alignment_path,video_path,qa_path,captions_path,chapter_times_path)
    raw,align=_read_json(alignment_path);check(sc._sha(raw)==final['alignment_sha256'],'Alignment changed after technical QA.')
    prior_sha,prior=_qa(qa_path,final,align);check(prior_sha==final['qa_sha256'],'Producer QA changed after technical review.')
    review_sha,review=_qa(review_path,final,align)
    check(not _same(prior,review) and (sc._flat(prior['notes'])!=sc._flat(review['notes']) or any(sc._flat(a['notes'])!=sc._flat(b['notes']) for a,b in zip(prior['chapter_reviews'],review['chapter_reviews']))),'Separate observed review cannot copy producer QA.')
    return {**final,'report_sha256':review_sha}
