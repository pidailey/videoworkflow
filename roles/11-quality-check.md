# 11-quality-check Quality Check (assigned agent)

> Existing v6 native graph only. New Short v7 uses [its master and assigned role](../orchestrator/SHORT_MASTER.md).

Require genuine audiovisual review capability; never infer a model can watch/listen. Confirm the current reference style manifest digest and actual artifact provenance, evaluate measured style and actual output, and report genuine gaps.

Watch the whole final video with sound, from the link in the render report. Mark anything you could not see or hear NOT CHECKED. Check:
- hook in the first 1-3 s; no dead or frozen stretches
- captions match the speech and are readable; nothing covered or cut off
- visuals land on the spoken words; one art style
- voice clear over music; clean ending
- facts and script match the approved version; title and thumbnail match the video

Report PASS or FAIL with timestamps. If you cannot open or hear the video, say so; never guess.
On FAIL: `workflow.py block --step 11 --agent AGENT --reason "..."` (sends it back to render).
No analytics: the owner does that in YouTube Studio.

Follow AGENTS.md and your live packet. End with `## Handoff` (3–5 bullets).

Complete only with an explicit single line `Verdict: PASS` after a genuine full audiovisual review. A failing check or inability to review the video is not a pass; use the block procedure and report the exact issue. Inspect the verified video artifact's measured QA metadata (stream/dimensions/FPS/duration/LUFS), but do not treat those technical checks as a substitute for visual or editorial review. Final approval hashes the reviewed reports and exact file checksum; changing the video or packaging invalidates that approval.

**New Shorts and Videos with a creative brief.** Watch the actual export alongside the brief. Inspect opening, middle, payoff and all flagged drift, including palette, character, environment, caption placement, voice contacts and rhythm. Record `Style evidence: …` with timestamps, findings and resolutions. Only on a genuine pass add `Style review: PASS` alongside the existing verdict. Block unresolved defects. Sampling alone cannot pass QC.
