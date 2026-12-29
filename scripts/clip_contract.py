"""Private v9 Pidailey AutoClip gate. Verify rights/skill evidence and actual
local media. No skill installation, remote download, paid/API invocation, or
publication. An observed claim is an attestation; only the assigned agent and
owner approval gates may establish identity and authorize publication.
"""
from __future__ import annotations
from pathlib import Path

try:
    from . import long_contract as lc
    from . import short_contract as sc
except ImportError:
    import long_contract as lc
    import short_contract as sc

MIN_SECONDS=30
MAX_SECONDS=50
MAX_SOURCE_SECONDS=86400
MAX_SOURCE_BYTES=32*1024**3
SKILL_ARTIFACT='pidailey-autoclip.md'
ClipContractError=lc.LongContractError
check=lc.check
SOURCE_FIELDS=('schema','source_sha256','source_duration_seconds','source_start_seconds','source_end_seconds','rights','skill','source_review')
QA_FIELDS=('schema','label','source_receipt_sha256','source_sha256','video_sha256','skill_sha256','reviewed_entire_video','selection_matches_source','source_rights_verified','original_or_authorized_edit','vertical_framing_and_captions','audio_and_visual_integrity','no_unapproved_material','notes')


def validate_source(source_receipt_path,source_path):
    raw,r=lc._read_json(source_receipt_path)
    p,sha,data,duration,fmt=lc._probe(source_path,MAX_SOURCE_SECONDS,.001,MAX_SOURCE_BYTES)
    check((sc._keys(r,SOURCE_FIELDS) or sc._keys(r,SOURCE_FIELDS+('source_url_sha256',)) and sc._hex(r['source_url_sha256'])) and type(r['schema']) is int and r['schema']==1 and r['source_sha256']==sha and lc._close(r['source_duration_seconds'],duration)
          and sc._number(r['source_start_seconds'],0,duration) and sc._number(r['source_end_seconds'],r['source_start_seconds'],duration)
          and r['source_end_seconds']-r['source_start_seconds']>=MIN_SECONDS,'Source receipt must bind an actual authorized source selection of at least 30 seconds.')
    check(any(x.get('codec_type')=='video' for x in data.get('streams',[])),'Actual clip source must contain readable video.')
    rights=r['rights'];check(sc._keys(rights,('label','verified','edit_allowed','publish_allowed','basis')) and rights['label']=='OBSERVED' and rights['verified'] is True and rights['edit_allowed'] is True and rights['publish_allowed'] is True and lc._text(rights['basis']),'Verified source edit and publication rights are required. This is not final publication authorization.')
    skill=r['skill'];check(sc._keys(skill,('name','sha256','label','verified_repo_approved','available','notes')) and skill['name']=='pidailey-autoclip' and sc._hex(skill['sha256']) and skill['label']=='OBSERVED' and skill['verified_repo_approved'] is True and skill['available'] is True and lc._text(skill['notes']),'Exact approved and available Pidailey AutoClip skill evidence required.')
    # Proof binds actual private skill bytes. Its approval/identity must also
    # be verified by the caller against the actual repository/skill registry.
    artifact=Path(source_receipt_path).parent/SKILL_ARTIFACT
    check(sc._sha(sc._read(artifact,lc.MAX_TEXT))==skill['sha256'],'Available exact skill artifact bytes do not match its verified digest.')
    review=r['source_review'];check(sc._keys(review,('label','selection_reviewed','no_unapproved_source','notes')) and review['label']=='OBSERVED' and review['selection_reviewed'] is True and review['no_unapproved_source'] is True and lc._text(review['notes']),'Observed source selection review is required.')
    # Decode selected source range rather than trust its thumbnail/metadata.
    # Full source length may be larger than the clip; no arbitrary hardcoded
    # source duration. Decode 1 frame at start/end of authorized selection.
    for t in (r['source_start_seconds'],max(r['source_start_seconds'],r['source_end_seconds']-.15)):
        # keep output strictly local and bound; seek then insist on a real
        # frame count to avoid treating a successful empty decode as proof.
        frame=lc._run(['ffmpeg','-nostdin','-v','error','-xerror','-protocol_whitelist','file,pipe','-format_whitelist',fmt,'-ss',str(t),'-i',str(p),'-map','0:v:0','-frames:v','1','-f','framehash','-'],90)
        check(any(row.strip() and not row.startswith(b'#') for row in frame.splitlines()),'Selected source video frame did not decode.')
    check(sc._digest_file(p,MAX_SOURCE_BYTES)==sha,'Clip source changed during source review.')
    return {'schema':1,'source_receipt_sha256':sc._sha(raw),'source_sha256':sha,'source_duration_seconds':duration,'source_start_seconds':r['source_start_seconds'],'source_end_seconds':r['source_end_seconds'],'skill_sha256':skill['sha256'],'rights_status':'attested',**({'source_url_sha256':r['source_url_sha256']} if 'source_url_sha256' in r else {})}


def _qa(path,proof):
    raw,q=lc._read_json(path)
    check(sc._keys(q,QA_FIELDS) and type(q['schema']) is int and q['schema']==1 and q['label']=='OBSERVED' and all(q[k]==proof[k] for k in QA_FIELDS[2:6]) and all(q[k] is True for k in QA_FIELDS[6:13]) and lc._text(q['notes']),'Observed full clip playback, exact source/skill linkage and rights QA are required.')
    return sc._sha(raw),q


def validate_result(source_receipt_path,source_path,clip_path,qa_path):
    source=validate_source(source_receipt_path,source_path)
    result=lc._video(clip_path,1080,1920,MIN_SECONDS,MAX_SECONDS,audio_optional=True)
    check(result['video_sha256']!=source['source_sha256'],'AutoClip result must be a distinct verified edited output.')
    check(result['actual_video_duration_seconds']<=source['source_end_seconds']-source['source_start_seconds']+1e-6,'Clip output exceeds the authorized source selection span; approve a new selection before extending it.')
    proof={**source,**result};digest,_=_qa(qa_path,proof)
    return {**proof,'qa_sha256':digest,'visual_playback_review':'attested'}


def validate_observed_review(source_receipt_path,source_path,clip_path,qa_path,review_path):
    proof=validate_result(source_receipt_path,source_path,clip_path,qa_path);prior_sha,prior=_qa(qa_path,proof)
    check(prior_sha==proof['qa_sha256'],'Producer clip QA changed during review.')
    sha,review=_qa(review_path,proof);check(sc._flat(review['notes'])!=sc._flat(prior['notes']),'Separate observed clip review must not copy producer QA.')
    return {**proof,'report_sha256':sha}
