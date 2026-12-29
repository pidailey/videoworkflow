# Production reference

## Lanes
- New Short (v7, vertical): [Short master](../orchestrator/SHORT_MASTER.md), 30–45 seconds (preferred 38–42). The four actual human-supervised stages are ChatGPT reference/script, Gemini voiceover, ChatGPT production, Claude upload; independent QA before owner final approval. Existing v6 Shorts retain the original role graph.
- Video (landscape): `--format video [--minutes N]`, original v6 graph, max 20 min.
- Clip (any topic): `--format clip`, skill `clip`; original commentary as text over rights-cleared clips, 15–50 s, no voiceover. Never bypass sign-in, paywalls or DRM.

## Pipeline
Shorts follow the `short` skill: Node canvas animation · Whisper (word timestamps) · FFmpeg (mux, captions, audio) · ffprobe (verify). New original animations use [Pidailey Ink](../codevideo/README.md) for drawing, movement and caption styling. The existing single-line caption, logo, audio, role and QA rules remain in force. Preserve already approved legacy art. Use the verified Codevideo pair on every new production. Keep one style throughout.

## Export
1080×1920, 30 fps (24 only if the reference demands), duration = narration + gentle end, ≈ −14 LUFS, music ducked, end fade.

## Voice
For v7 Short, follow the master and exact approved self-contained Gemini brief; voice, language, emotion and pace are production-specific. No Rea Video in the Gemini step; exact approved script and verified actual 30–45 second narration only. For the v6 graph, Gemini TTS **Charon**. Direction format, quota, checks and trim: `roles/07-voice.md`. No heavy denoise; clean sentence ends. The voice step does not mux or burn captions; use the verified assigned agent with authorized Charon capability.

## Reference learning
For new v7 Shorts, ChatGPT follows the [master reference analysis](../orchestrator/SHORT_MASTER.md), verifies actual evidence before topic approval and prepares the original approved script/voice handoff. Existing v6 Short or Video with an owner-supplied public YouTube reference keeps its assigned intake procedure: the assigned reference intake agent (01) completes [reference learning](../codevideo/presets/README.md) before research starts. Art waits for the approved storyline and completed intake. Otherwise use the pinned creative brief. Only original assets belong in the new work.

## Motion and art
Purposeful animation; no still pose held over narration; no morph/region-move passed off as character animation; no code shapes over painted plates.

## Quality gates
Before new v7 Short stage 03, obtain and record the explicit owner backend choice, and complete the actual independent audiovisual QA gate before final approval/04 upload; any changed output requires reviewed matching evidence. For v6, before rendering Shorts or Videos, obtain and record the owner's Internal Hardware / Google Colab choice; clips always use internal rendering. Show the cosmetic render card only after the recorded backend choice, and before claim/render; clips show the internal card automatically. A rerender after QC failure or owner rejection resets steps 09–12, render/final approval and the registered timestamps/final_video only. Existing files and upstream artifacts are retained; packaging and QC must run again. A new choice is required. Google Colab is conditional on [verified setup and entitlement](colab.md); no legacy notebook execution or silent fallback.

**V6 graph:** Hook chosen from ≥5 · open gap + loop + comment trigger · match/gap stated · contact sheet viewed · captions word-synced · logo top-right only · title+thumbnail checked as a pair, first frame matches · ffprobe specs and loudness reported · honest gaps · nothing published before final approval.

## Failures
429/quota: stop, report reset time. Reference unmatchable: propose closest version, owner decides. Slow render: preview 10 s first. Any paid step: ask.

## Cleanup
After final approval and upload, `python3 scripts/workflow.py finish --run <run> --owner-authorized --expect-revision N` deletes the run folder. No archival upload or resurrection of removed runs. Bounded evidence checkpoints support recovery of active runs only; exact owner authorization and current artifact integrity are required.

## Learning
The owner reviews YouTube Studio. Research may use owner-authorized vidIQ or YouTube competitor/retention evidence if available; pass actual counts and provenance to the local Studio toolkit, otherwise state the gap. Optional: `python3 scripts/memory.py record ...` with real numbers.

The private Pidailey Studio analytics feedback tool exposes measured channel/video-level metrics for authorized agents. Read it privately before topic, hook, script and critic decisions if connected. Use meaningful sample sizes, distinguish editorial scores from observed retention, and avoid inferring causal creative lessons from aggregates without examining the relevant videos. Keep raw metrics, account IDs, private artifact links and private Site credentials out of this public repository. Owner-confirmed app recovery requests must still pass current state/claim/approval checks.

For console synchronization, see [Companion console synchronization](console-sync.md). Read-only refresh does not bypass workflow approval or publishing gates.
