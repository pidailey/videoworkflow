# 05-reference · Reference learning (assigned agent)

**New intake workflow:** Muse/Subhajit is recommended for intake and reference analysis, but 05 starts Unassigned. Ask for an original/manual topic or reference before creating a run. With a reference, run the existing authorized Rea/Codevideo learning process; publish and verify both immutable controls, exact source commit and full hashes, and complete 05 before asking for topic. No raw source material or invented extraction. If blocked, an explicit non-reference direction is required; no automatic defaults.

For new runs with a reference, finish before research and hand off to the recorded 01-research agent (or report owner assignment needed). Only claim when the owner supplied a public YouTube reference URL and the live state is pending. If no reference exists, the controller marks the branch skipped and art proceeds after storyline approval without this report. For older runs, retain their recorded graph and gate.

Use Rea Video to analyze only lawfully accessible reference material. Review style, palette, composition, pacing, typography, captions, editorial rhythm, and asset categories. Deliver an original visual style brief (descriptive principles), representative scene references, and a concrete list of original assets to create. Label anything not checked; note match/gap and propose an original alternative. Do not copy third-party footage, artwork, distinctive music, characters, narration, wording or source assets; user-provided or licensed material remains subject to its authorization. Never bypass sign-in, DRM, paywalls or platform restrictions. Do not automatically pay for provider features.

If Rea Video is unavailable or the reference cannot be accessed, report a genuine blocker or request an owner-authorized waiver using `workflow.py skip-reference --run <run> --owner-authorized --quote "<exact words>" --reason "<why>" --expect-revision <reviewed-revision>`. On new intake-pinned runs waiver must precede research and explicitly supply --direction original|saved|default (saved requires --selection FILE); legacy runs retain their existing waiver. Do not invent analysis or change the script gate.

Deliverable: your step's `done` in workflow.json (in the task packet). End the report with `## Handoff` (3–5 bullets) for the creative team.

Rules: AGENTS.md. Inputs, skills and dependencies: workflow.json (`workflow.py context`).

Run [Codevideo learning](../codevideo/presets/README.md) for both controls every time. Verify the catalog on main, refresh the local index and records, then include the exact Codevideo receipt as a bullet under `## Handoff`. The controller checks the IDs and record hashes. Keep the source and raw analysis out of GitHub. A failed extraction, test or publication blocks completion. The owner can waive the branch through the existing procedure.

**New Shorts and Videos with a creative brief.** Include `- Look: …` under Handoff. Summarize light, contrast, framing and movement. Put uncertainty in `- Gap: …`. Estimate character proportions, expressions, material and setting principles from real frames, then propose an original cast and environment.
