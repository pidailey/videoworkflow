# 09-render-qa — Earth stops spinning

- Run: `2026-12-28-earth-stopped-spinning`; agent: Muse/Subhajit
- Backend: Internal Hardware (Muse sandbox). Owner switch quote: "Switch to Internal Hardware and render 09 now" — prior claim released, render gate re-recorded `internal` at revision 42→43, re-claimed revision 44. Status card presented by main agent at step start.
- Render: codevideo pipeline, `buildFilm()` + `renderCodeAnimation`, narration Charon WAV verified SHA-256 `955a3bc1ff0ee31e2ea364ce649613f7726a747e458be5e2e0998507ef289d1e`, 3,158,444 bytes, 65.80s. No narration stretch/trim. No BGM (none specified).

## Final artifact
- final.mp4: https://drive.google.com/file/d/1Xh14D9xRezYnLCJrMvgcBLfkiLdXByEj/view?usp=drivesdk (Anyone with the link: Viewer; Drive folder `subhajit-workflow/2026-12-28-earth-stopped-spinning`)
- Size 10,050,938 bytes; SHA-256 `248870d91ba9dfc7c419de6a2343f3811e32739acdb7afa7b27118345074479b`; registered `final_video` and verified with controller QA.
- thumbnail.png (1080×1920, from verified thumbnail.svg base): https://drive.google.com/file/d/19ipyJmHqFBriNVkybswyoUb68IffbU6K/view?usp=drivesdk (Anyone with the link: Viewer); 131,870 bytes; SHA-256 `eb98eb8e1553c42624e76730956293948225669fc4788ea926fe58728b90cecd`. Registry thumbnail remains the verified SVG base from 06-art.

## QA (actual export measured)
| Check | Result |
|---|---|
| Dimensions / fps / frames | 1080×1920, 30/1 fps, 1,974 frames |
| Duration | 65.800s = narration 65.80s |
| Codecs | H.264 video, AAC stereo 48kHz audio |
| Loudness / true peak | −14.03 LUFS, −0.89 dBTP (controller QA agrees) |
| Captions | Single lower line, no box, readable in contact sheets; cues match 08 sync table / SRT (b01 0.00–b10 65.80) |
| Opening | Action in first second (globe locks, figure slides); frames 0/0.5/1/2/4s inspected |
| Contacts | Frames at 3.54/8.14/19.54/25.42/30.06/36.66/41.68/49.84/57.32/64.60s and 65.6s final inspected; MODELED legible b09; logo top-right |
| Static holds | Frame-hash sample at 2fps: no identical consecutive samples |
| Thumbnail | Visually inspected: "EARTH STOPS. YOU DON'T.", locked globe, sliding figure |
| Validate | 0 errors, 0 warnings |

Full-motion playback with sound: NOT CHECKED by ear (headless sandbox); sync verified against measured word onsets, contact frames and loudness measurement. 11-quality-check should watch with sound.

## Handoff
- Next: 10-package (ChatGPT) — title/thumbnail pairing against frame one; hook "Earth stops spinning. But you keep moving."
- Final: Drive link above, 65.80s, SHA above; thumbnail PNG link above.
- Captions SRT: `motion/captions.srt`; no BGM/music credit.
- Approvals: topic/storyline/render approved; final still pending (owner gate, not given here).
