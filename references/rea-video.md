# rea-video — reference breakdown tool

- Repo: https://github.com/JuneYaooo/rea-video
- Reviewed upstream pin (install separately on the actual worker): `f5226aeb83968d03dc2f6a557e119accb34c44e9`
- License: see upstream repo. Local, free; optional paid VLM/Capsule parts are NOT used without explicit owner approval.

## Install (isolated, per machine)
```bash
git clone https://github.com/JuneYaooo/rea-video ~/workspace/rea-video
cd ~/workspace/rea-video && git checkout f5226aeb83968d03dc2f6a557e119accb34c44e9
python3 -m venv .venv && .venv/bin/pip install -e .
.venv/bin/rea-video --help
```
Review code before running (third-party). Keep in its own folder/venv.

## Required analysis workflow

Every study uses [Codevideo learning](../codevideo/presets/README.md), including standalone analysis requests. Use the installed Rea Python environment for the shared command. Complete test renders, storage and GitHub verification before reporting success. The private numerical summary helps with frame review.

For new Short v7, ChatGPT follows [the master](../orchestrator/SHORT_MASTER.md) for actual Rea Video analysis, six evidence classes, full script/voice/visual study, verified reference receipt before topic, then original approved script and voice package for Gemini. New Video v8 reference route uses [Video master](../orchestrator/VIDEO_MASTER.md) for actual chapter-level Rea Video and supporting analysis, verified controls before topic and original approved chapter package. Gemini narration never requires the reference/source media. Use both verified IDs in the [reference handoff](../codevideo/presets/README.md#production-handoff). Topic-only completes intake without extraction and retains the explicitly selected creative direction; verify actual tool availability and analysis output for every reference.

Obtain material only where permitted. Review shots manually, especially pacing, typography, camera, composition and audio. Describe the original assets needed. Record limitations of pixel-only analysis. Remove temporary downloads after verification unless the owner asks to retain them. Never publish source media or raw reports.

For the Short and Video reference routes, follow the actual master evidence checkpoint before confirming the topic. Follow [Reference / intake](../orchestrator/INTAKE.md) and the native [full style manifest verifier](../scripts/style_manifest.py). Reuse original visual control records only; no copyrighted source video, audio, artwork, raw analysis or private assets are published.
