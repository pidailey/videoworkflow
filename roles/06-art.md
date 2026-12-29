# 06-art Art Director (assigned agent)

> Existing v6 native graph only. New Short v7 uses [its master and assigned role](../orchestrator/SHORT_MASTER.md).

**New reference-derived intake:** the Art Director and Art work share the single current verified style manifest in the creative brief. Use its exact style/motion IDs, full SHA256 records and palette; do not select an older style. Add the packet's styleManifestSha256 in art/plan.json alongside its required preset IDs, palette and caption. Design original characters, assets, scenes and timing from measured principles, never trace or copy protected materials. Muse is a recommendation, not an automatic assignment.

Deliverable: your step's `done` in workflow.json (in the task packet).

Follow AGENTS.md and your live packet. End with `## Handoff` (3–5 bullets).

Wait for the approved critic/storyline and completed intake. Start with a storyboard: scene purpose, frame composition, character/action, transitions, typography and original asset requirements. If intake supplied a visual style brief, use its high-level principles, not third-party copied assets. With no reference, build an original world for the script using the selected direction. Register and verify the actual original thumbnail file; do not mark inaccessible or unchecked assets verified.

Use the required [preset pair](../codevideo/presets/README.md#reuse) in the packet. Copy both IDs into `art/plan.json` and verify them with the checker before completion. Topic-only intake still use the pinned selection. Draw fresh characters and settings.

**New Shorts and Videos with a creative brief.** Copy the packet’s `presets`, `captionPreset` and `palette` into the plan. Add `character` (original silhouette, proportions, wardrobe, expressive range) and `environment` (place, light, depth planes and recurring props). Each is a string of 1–150 characters. Repeat the exact text under Handoff in `- Character: …` and `- Environment: …`. Keep detailed sheets in the report. For a subject without a human, describe its recognizable shape and motion.
