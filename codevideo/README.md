# Codevideo · Pidailey Ink v1

Use this kit for new original Shorts and Videos in the shared cartoon style. Carry forward the ink, face proportions, acting and camera language. Invent the cast, world, props, sound design and sequence for the current idea. A silent greenhouse and a diver finding a luminous shell are **practice scenes**. Neither belongs in a new run.

Start with the live packet, your card and [agent policy](../AGENTS.md). For new v7 Short use the [master](../orchestrator/SHORT_MASTER.md) and assigned packet; assigned 01 analyzes/pins reference controls and prepares the original brief, 03 renders with verified voice/word timing. New v8 Video uses [Video master](../orchestrator/VIDEO_MASTER.md); follow actual topic/reference stage and chapter master timing. Preserve already approved legacy art. Clips keep their separate workflow. This kit leaves run state and production approvals to the controller.

## Save or reuse a reference

Every video study follows [one procedure](presets/README.md) through verified storage. Any agent may handle a standalone study. The assigned reference intake agent handles production references (01). The [catalog](presets/index.json) supplies reusable controls and the benchmark pair. All new Shorts and Videos carry both controls.

## Handoffs

Follow the current [Short master](../orchestrator/SHORT_MASTER.md) or [Video master](../orchestrator/VIDEO_MASTER.md) and exact assigned role. Keep stable beat IDs through review, art, measured narration, alignment, motion and independent QA.

| Format/route | Assigned stages and production handoff |
|---|---|
| Short v7 | ChatGPT 01 verifies authorized reference/original script and prepares the approved voice brief; Gemini 02 provides actual narration; ChatGPT 03 independently verifies voice, animates, renders and packages, with separate actual independent QA; Claude 04 independently reviews exact media, metadata and source evidence; human publication only. |
| Video v8 topic | Gemini 01 researches; ChatGPT 02 obtains storyline approval and builds chapter storyboard/assets; Gemini 03 supplies actual numbered narration takes; ChatGPT 04 assembles/verifies master/alignment; ChatGPT 05 renders with owner backend and independent QA; Claude 06 independently reviews exact media, metadata and source evidence; human publication only. |
| Video v8 reference | ChatGPT 01 verifies actual reference/original approved script and storyboard; Gemini 02 supplies actual numbered takes; ChatGPT 03 assembles/verifies master, animates/renders with actual backend and independent QA; Claude 04 independently reviews exact media, metadata and source evidence; human publication only. |

Ask once at intake; only the recorded assigned agent may act in production. Agents are explicitly selected, never defaults. A topic-only intake uses the packet’s pinned direction. Keep the palette, caption donor, motion, character and world consistent through the actual final review.

## Setup

Reading the [style sheet](styles/README.md), analysis and handoff examples requires no install. For art and motion use the existing [production setup](../docs/setup.md) in the same checkout. Keep Node 22.19+, npm 10+, Python 3.10+ and FFmpeg available. From the repo root the minimal kit checks are

```sh
npm ci --prefix skills/short
python3 codevideo/assets/font.py
node codevideo/check.mjs codevideo/examples/plan.json codevideo/examples/alignment.json
node --test codevideo/tests/*.test.mjs
```

The font restorer uses HTTPS and `dpkg-deb`, verifies both the package and the font and extracts locally without root. Offline, supply the hash-matched Open Sans ExtraBold and its copyright file in `codevideo/assets/.local/`. See [pins](assets/font.py). The renderer loads the existing repo logo. Do the same setup on the chosen backend.

For kit development outside a production run, inspect both formats with a fresh scratch path. This writes editable sample SVGs, synthetic cues, SRT and two frame sheets. It never creates a workflow run.

```sh
node codevideo/examples/proof.mjs /tmp/ink-proof
```

## Visual research

Use the [Rea Video installation](../references/rea-video.md) through [Codevideo learning](presets/README.md). The command disables VLM, transcription, stem separation, OCR, packaging, moments and survey. It returns a numerical summary and preset IDs. This command alone does not perform the full new Short v7 or Video v8 reference master study: use actual authorized supporting ASR/vocal/OCR/visual analysis and manual inspection where available, mark the actual evidence classes, and disclose unavailable dimensions. Keep the working media and raw outputs outside Git. Inspect the shortest and longest candidates, the opening, important reveals and the ending against the actual recording. Review lettering, audio and synchronization manually. Record unchecked items. The [reference notes](analysis/README.md) show why cut counts and inferred media labels need review.

Put the [verified receipt](presets/README.md#production-handoff) under `## Handoff`. In the exact assigned reference intake report separate **observed at time**, **confidence or gap**, **adaptation for this topic**, and **original layers needed**. Use descriptions, never borrowed imagery, script, distinctive sound or characters. Follow the existing failure and waiver path if the source is unavailable. Remove temporary reference media per the reference policy.

## Building a new episode

For new Short v7, the assigned 03-production stage owns applicable art, motion and export techniques below after verified narration and actual backend approval. For new v8 Video, the assigned topic 02 storyboard and 04/05 assembly/render, or reference 03 production, use applicable original technique and real chapter narration master.

**Art and storyboard** starts from the structure of [plan.json](examples/plan.json). Use the pair from the packet in `presets` for topic-only intake. Create fresh SVGs in `runs/<run>/art/`. Asset paths are relative to that folder. Use only trusted, self-contained art. Give each layer a normalized pivot, with [0,0] top left and [0.5,1] bottom center. Planes are far, subject, prop, near and fx. List all required layers per beat. Add the composition, action and reaction. Keep filenames simple. Export the thumbnail separately under existing rules. [Worlds](examples/worlds.mjs) shows how to draw new layers with [SVG helpers](assets/layers.mjs).

**Motion and synchronization** builds a local [alignment](examples/alignment.json) from actual timestamps. Times are seconds. `lead` is the recording offset in the film, applied once. `duration` includes any gentle ending. Supply first and action words exactly. For repeats set a zero-based `occurrence` in the full take. For each caption phrase use one beat. Multiple beats may share a shot and continuous animation. The first picture begins at zero, the first caption at speech onset.

```sh
node codevideo/check.mjs "$RUN_DIR/art/plan.json"
node codevideo/check.mjs "$RUN_DIR/art/plan.json" "$LOCAL_ALIGNMENT"
```

The first check validates the plan and layer declarations. The second also checks timing, word ambiguity and action placement. The [scene loader](motion/scene.mjs) reads the SVGs at execution and rejects undeclared sprite use. Confirm the actual art, transcript and filenames yourself. Checks are local aids, not approval evidence.

The following imports work from `runs/<run>/motion/motion.mjs`. Define the local painter for the episode. See [the working demonstration](examples/demo.mjs) for gestures, separate layers, wardrobe, wrist attachments and camera movement. Use the run's own art and real timing.

```js
import { scene } from '../../../codevideo/motion/scene.mjs'
import { renderCodeAnimation } from '../../../skills/short/scripts/b-code-motion-kit.mjs'

// During authorized assigned rendering, with the actual run inputs
const film = await scene(planPath, alignment, paintEpisode)
await renderCodeAnimation({ ...film.render, audioSpec, outputMp4Path })
```

`paintEpisode(ctx, shot, sprite, beat)` is synchronous. It draws every visible layer in order, including the full background. Call `sprite(layerId,x,y,width,height)` at its declared pivot. Use `shot.t` for continuous motion, `shot.u` for local seconds, `shot.p` for normalized progress, and `shot.cue` for local contact time. Use `film.cues` for the sync table and `film.subtitles` for SRT. The stage already draws one caption and the logo. Supply the selected backend's existing audio and output contract. Do not burn captions twice.

**Production and independent QA** check the opening at 0, 0.5, 1, 2 and 4 seconds where available. Inspect a frame before, on and after every critical contact. Check joints, gaze, props, caption fit, corners, audio and the last frame. Use the [production checks](../docs/production.md) and [skill](../skills/short/SKILL.md). A pixel difference alone cannot tell whether a character is acting. Keep real outputs in the managed Drive folder and only authorized preview JPEGs in Git.
