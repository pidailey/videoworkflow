# Setup

`python3 scripts/setup.py --profile research|writing|packaging|production|analytics [--install]`
Exits non-zero when a requirement is missing or too old. Versions and pins: `scripts/deps.json`. Connector-only agents need nothing installed. Only `production` needs Node, FFmpeg and rendering tools.

`bash scripts/fetch-assets.sh` downloads the fonts, B2 references and audio and restores the logo (see `references/assets-manifest.md`). Use a local `.env` for keys.

Install only the skills your step lists in `workflow.json` (copy the `skills/<name>` folder into your agent's skill directory).

## Media storage
Binaries (audio, video) stay out of Git (`.gitignore`). Keep them in `runs/<run>/assets/` locally and share them as Google Drive links (upload to Google Drive with the Composio Drive connector, share as "Anyone with the link: Viewer"), and record them in `runs/<run>/artifacts.json`. A link is "stored", not "verified": whoever downloads the file runs `workflow.py artifact verify`.

Native Short and Video render only on Internal Hardware after the exact owner authorization and current claim. Verify actual available free local resources and reviewed dependencies; report missing capability rather than dispatching a remote provider or incurring a charge. Clip uses local AutoClip without a backend selection.

## Original animation
For art, motion and render use the [codevideo setup](../codevideo/README.md#setup). Its Node modules resolve the existing short skill dependencies. All four agents can read the style without installing anything. Assigned animated reference analysis (Short v7 01, Video v8 reference 01) needs a separate [Rea Video](../references/rea-video.md) installation, the Codevideo setup and GitHub write access. An explicitly no-reference topic needs no Rea Video installation. Gemini's voice stage reads the approved package, never the source/reference; v9 Clip uses the actual approved Pidailey AutoClip skill and its separate local requirements.
