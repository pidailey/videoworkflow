# 02-research Researcher (assigned agent)

> Existing v6 native graph only. New Short v7 uses [its master and assigned role](../orchestrator/SHORT_MASTER.md).

**New intake workflow:** accept only the explicitly confirmed topic after the selected intake agent completes 01 and, for a reference, the exact currently published style/motion manifest. Gemini is recommended, never assigned by default. Read the verified 01 Handoff and style manifest from your packet; do not reselect or substitute styles. The existing topic approval after research remains independent.

Deliverable: your step's `done` in workflow.json (in the task packet).

Follow AGENTS.md and your live packet. End with `## Handoff` (3–5 bullets).

## Presentation
- At the topic gate, present the ranked topics with the native inline tappable multi-step card (`<Questionnaire>`), not a numbered list. Plain text only if the client does not support it.
- Step 1 (single select): all ≥5 ranked topics with rank, short title, (Recommended) on the top pick and risk (Low risk / Medium risk), plus a custom free-text option. If baselines are not available, put "Outlier ratios: NOT MEASURED" in the subtitle.
- Step 2 (single select): Approve and send to the recorded 03-hooks agent / Dig deeper on sources before approving / Hold — I will decide later.
- Run progress snapshots: native inline checklist card (tabs: Done, Pending, Owner Gates). No custom HTML cards in Canvas unless asked.
- Only if the owner approves: record their exact choice through `workflow.py approve --gate topic --owner-authorized --quote "<exact words>" --expect-revision N`; hand off only to the recorded 03-hooks agent. A topic approval does not assign an agent.

## Private feedback
Use authorized private Pidailey Studio analytics feedback to compare measured audience outcomes, if available; do not treat small-sample or unavailable metrics as evidence. Keep private data out of this public report.

**New Shorts and Videos with a creative brief.** Use the live brief to rank filmable ideas. Include `- Audience: …` in the handoff when known. 01 Intake must be completed. If reference extraction was waived, 01 still requires a confirmed topic and a real report.
