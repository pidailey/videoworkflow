---
name: stickman-shorts
description: "Pidailey Ink original animation, natural narration, word-led motion, single-line captions, branding and QA; legacy B2 only for previously approved storyboards."
---

# Original animation — scoped entrypoint

Use the live packet, your card, and [Codevideo](../../codevideo/README.md) **only for the assigned step**. Use the `pidailey-ink-v1` base renderer with the **reviewed creative direction**, both preset IDs and the independent caption donor from the live packet. Preserve the exact current approved direction and reference evidence or explicitly no-reference original direction; do not ask the owner again or substitute defaults. Preserve already approved legacy art; only a previously approved B2 storyboard needs the [detailed B2 recipe](references/b2-colorful-handdrawn.md). Never load its plates for Ink, blend the styles, or copy a reference's footage, compositions, script, characters or music. Reference studies follow [one shared learning procedure](../../codevideo/presets/README.md).

New [Short v7](../../orchestrator/SHORT_MASTER.md) uses 03 production after verified 02 voice and owner Internal Hardware approval, 30–45 s (prefer 38–42). New [Video v8](../../orchestrator/VIDEO_MASTER.md) uses its actual topic/reference route, landscape ≤1500 s and verified chapter/master timing. Both require independent QA and final approval before Claude upload; use the applicable original technical requirements in the current assigned role.

## Choose the assigned step

- **Art and storyboard:** original SVG scene, props and thumbnail base; pinned plan and protected caption area. Use style, pivots and composition from the Codevideo handoff. For runs with a creative brief, copy `presets`, `captionPreset` and `palette` exactly into `art/plan.json`; add `character` and `environment` strings of 1–150 characters each and repeat them exactly under Handoff as `- Character: …` and `- Environment: …`. Follow the actual approved storyline and visual handoff, never invent donor observations. Keep layer files for fixes.
- **Motion and synchronization:** measured final narration word times, beat IDs, timeline, cue/contact frames, camera and original code animation. `scripts/align_words.py` measures word timestamps using faster-whisper. Build one deterministic timeline, account for voice offset once, and produce a sync table and matching SRT. Preserve plan pins, character, environment and palette; independent caption donor controls geometry within brand safety limits only.
- **Render/QA:** follow the current master and assigned production/render role. Verify owner Internal Hardware approval and available local prerequisites before claim/render. Render the approved art and motion with the same pinned controls; use the technical checklist below. Never change approved script or narration. Only the designated Gemini voiceover stage creates narration; only the designated Claude upload stage uploads after independent QA and explicit owner approval.

## Setup for this format

Use the [Codevideo setup](../../codevideo/README.md#setup) for Ink: Node 22.19+, npm 10+, Python 3.10+, FFmpeg/ffprobe, locked `@napi-rs/canvas` and `sharp` (`npm ci`), and the checksum-pinned Open Sans font via `python3 codevideo/assets/font.py`. Codevideo reads the repo's base64 logo directly. Only approved legacy B2 storyboards need its additional asset restoration from the detailed recipe. No automatic music fetch; use original or user-provided tracks only and preserve actual required credits. Report missing dependencies; do not claim installation success if checks fail.

## Shared quality requirements

- Shorts 1080×1920; Videos 1920×1080. True rendered 30 fps, full-bleed frames at all camera extremes. Duration follows natural narration: no time stretching, pause compression or forced target seconds. Use the format and bounds in the task packet.
- Start with moving action and curiosity in 1–3 seconds, no intro; at least two visual beats in the opening four seconds. Visuals change on spoken action beats (measured words), not merely on a fixed slideshow timer. Maintain consistent original style. Do not invent unverified factual detail. Preserve approved script and beat IDs.
- Single lower caption line, no background, pill or box; short semantic phrases starting on the first spoken word. Do not duplicate caption text in headings. Match SRT exactly. Small transparent Pidailey logo top-right only, with no backing disc or extra location/date stamp. Codevideo applies the selected caption donor within brand safety limits and already draws the mark and caption; do not burn either twice.
- Voice is intelligible first; optional authorized BGM ducked beneath it. Verify natural audio tail, no clipping/sample jumps/static. Target ~−14 LUFS, true peak ≤−0.5 dBTP, AAC stereo 160 kbps. Render frame-by-frame with FFmpeg `image2pipe` / libx264, yuv420p, faststart. Use the verified format's width, height and duration.
- Inspect contact sheet + opening 0/0.5/1/2/4 s, before/on/after critical contacts and scene transitions, final frame, caption fit, corners and logo. Verify framing, action and sync against spoken words; frame-diff checks (sample every 0.5 s) detect unintended static holds but cannot prove acting. If not viewed, say NOT CHECKED. Measure actual ffprobe dimensions/FPS/frame count, duration, loudness and peak; never invent evidence.
- Deliver approved MP4, matching format thumbnail, timed SRT, upload kit (title + alternate, description, lower-case hashtags and applicable music credit), exact technical evidence, and reusable art/code/word-alignment files. Keep binaries in the managed Drive location; only authorized small JPEG previews enter Git. Fix surgical defects using saved assets, not regenerated narration or plates.

Never publish, post, schedule, upload or spend paid credits without explicit owner authorization at the assigned gate. Report actual gaps and continue only within the assigned role.
