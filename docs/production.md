# Production reference

## Lanes
- New Short (v7, vertical): [Short master](../orchestrator/SHORT_MASTER.md), 30–45 seconds (preferred 38–42). The four actual human-supervised stages are ChatGPT reference/script, Gemini voiceover, ChatGPT production, Claude final review; independent QA before owner final approval.
- New Video v8 (landscape): [Video master](../orchestrator/VIDEO_MASTER.md), `--format video --route topic|reference [--minutes N]`; 1920×1080, full encoded maximum 1500 s (25 minutes). Topic six locks, reference four; chapter scripts/actual verified narration, independent QA and Claude final review.
- New Clip v9: [Clip master](../orchestrator/CLIP_MASTER.md), `--format clip`; actual 30–50 s vertical original commentary/context as appropriate over rights-authorized actual footage, no generated voiceover. Muse complete AutoClip production then Claude final review. No access bypass.

## Pipeline
Shorts follow the `short` skill: Node canvas animation · Whisper (word timestamps) · FFmpeg (mux, captions, audio) · ffprobe (verify). New original animations use [Pidailey Ink](../codevideo/README.md) for drawing, movement and caption styling. The existing single-line caption, logo, audio, role and QA rules remain in force. Preserve already approved legacy art. Use the verified Codevideo pair on every new production. Keep one style throughout.

## Export
Shorts 1080×1920, normally 30 fps; v7 actual 30–45 s. V8 Video actual landscape 1920×1080, full ≤1500 s. V9 Clip actual vertical 1080×1920 30–50 s, authorized source audio. Apply actual format/packet specs, measured loudness and authorized sound only; no protected music sourcing or padding.

## Voice
For v7 Short, follow the master and exact approved self-contained Gemini brief; voice, language, emotion and pace are production-specific. No Rea Video in the Gemini step; exact approved script and verified actual 30–45 second narration only. For v8 Video use its actual approved five-file chapter brief, original consistent voice, calibrated numbered takes/verified manifest, actual independent master alignment. V9 Clip has no generated voice. No heavy denoise; clean sentence ends. The voice step does not mux or burn captions; use the verified assigned Gemini agent with actual authorized voice capability.

## Reference learning
For new v7 Shorts, ChatGPT follows the [master reference analysis](../orchestrator/SHORT_MASTER.md), verifies actual evidence before topic approval and prepares the original approved script/voice handoff. New v8 reference Video follows its [master](../orchestrator/VIDEO_MASTER.md) for actual verified Rea Video/supporting tools before original subject research/approved chapter brief. V9 Clip is a rights/source operation, not animation reference learning. The assigned Short 01 or Video reference 01 completes actual [reference learning](../codevideo/presets/README.md) and master evidence before owner topic/storyline approval. Art waits for the approved storyline and completed intake. Otherwise use the pinned creative brief. Only original assets belong in the new work.

## Visual Quality

When creating a native run in the website or SDK, select either **Effort** (Low, Medium or High) or, for Short/Video, a saved **Rea Video style** from an actual verified reference study. The optional choice is immutable for that run; older runs without a selection retain their approved policy. Never edit the run state to change it. Saved styles are private-library receipts pinned at creation; the agent sees only vetted, public-safe renderer controls, not private names, source recordings or raw analysis.

- **Low:** shortest practical visual production budget, focused original visual plan and simple purposeful motion, one planned pass plus required corrections.
- **Medium:** balanced budget, scene-specific detail, coordinated motion and targeted refinement.
- **High:** largest relative budget, richer original assets, layered storytelling, polished motion and iterative preview review.

These tiers govern relative production effort, not guaranteed clock-time, media duration, provider entitlement or spending. Saved visual controls guide original art, caption geometry, pacing and motion; they never bypass actual reference evidence, source rights, existing owner approvals, native duration/format, independent QA or final publish approval. Where pinned controls conflict, stop before material changes and obtain owner clarification. Narration and upload stages keep their existing narrow scopes. Every actual visual role receives its current selection in the canonical agent packet.

## Motion and art
Purposeful animation; no still pose held over narration; no morph/region-move passed off as character animation; no code shapes over painted plates.

## Quality gates
Before new v7 Short stage 03, obtain and record the explicit owner approval of Internal Hardware, and complete the actual independent audiovisual QA gate before final approval/04 review; any changed output requires reviewed matching evidence. V8 Video requires actual owner approval of Internal Hardware for topic 05/reference 03 and independent voice/audio/chapter verification; separate actual independent review before final review. V9 Clip uses actual source/rights gate and locally approved AutoClip; independent rights/audiovisual review and owner approval before Claude final review. For Short/Video, verify actual approved local rendering capability and private inputs before execution. Rerenders require current matching approval and independent actual QA. No remote or paid fallback.

**Production quality:** use the current master’s narrative, visual, sound, actual playback, caption/technical, evidence and independent QA requirements; never publish before final authorization.

## Failures
429/quota: stop, report reset time. Reference unmatchable: propose closest version, owner decides. Slow render: preview 10 s first. Any paid step: ask.

## Cleanup
Native run removal is a separate website/SDK-only operation for the exact verified creator; agents never initialize or delete runs, and `workflow.py finish` does not delete current native runs. No archival upload or resurrection of removed runs. Bounded evidence checkpoints support recovery of active runs only; exact owner authorization and current artifact integrity are required.

## Learning
The owner reviews YouTube Studio. Research may use owner-authorized vidIQ or YouTube competitor/retention evidence if available; pass actual counts and provenance to the local Studio toolkit, otherwise state the gap. Optional: `python3 scripts/memory.py record ...` with real numbers.

The private Pidailey Studio analytics feedback tool exposes measured channel/video-level metrics for authorized agents. Read it privately before topic, hook, script and critic decisions if connected. Use meaningful sample sizes, distinguish editorial scores from observed retention, and avoid inferring causal creative lessons from aggregates without examining the relevant videos. Keep raw metrics, account IDs, private artifact links and private Site credentials out of this public repository. Owner-confirmed app recovery requests must still pass current state/claim/approval checks.

For console synchronization, see [Companion console synchronization](console-sync.md). Read-only refresh does not bypass workflow approval or publishing gates.
