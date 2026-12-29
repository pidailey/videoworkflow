# Setup

Choose one path after reading [agent policy](../AGENTS.md) and your own card:

- **Connector-only agent:** no checkout or dependency install. Follow [MCP procedure](mcp.md), pin current main and fetch only the required files from the actual assigned packet.
- **Local agent or maintainer:** clone the public repository into an isolated working directory, then check only the required profile. Example:

  ```sh
  git clone https://github.com/pidailey/workflow.git
  cd workflow
  python3 scripts/setup.py --profile research
  ```

  Choose one profile: `research`, `writing`, `packaging`, `production`, or `analytics`. The checker exits nonzero for missing/old requirements. Use `--install` only for authorized production dependencies; it is not a universal installer. Versions and pins: [dependencies](../scripts/deps.json) and [versions](../VERSIONS.md).
- **Human website/SDK:** use [Workflow](https://workflow.pidailey.workers.dev/) or the [Python SDK install](../sdk/README.md#install) with registered email and inbox code. These are the only supported run create/delete entrypoints; agents do not perform lifecycle actions.

`bash scripts/fetch-assets.sh` downloads the fonts, B2 references and audio and restores the logo (see `references/assets-manifest.md`). Use a local `.env` for keys. See [canonical names and private references](naming.md) before matching any provider or storage identity.

Install only the skills the current assigned packet lists (copy the `skills/<name>` folder into your agent's skill directory).

## Media storage
Binaries (audio, video) stay out of Git (`.gitignore`). Keep them in `runs/<run>/assets/` locally. Use the exact verified [run storage mapping](server-drive.md) and authorized transfer path; only approved individual deliverables may receive anyone-with-link viewer permissions. Keep actual private links out of public Git; record the required public-safe artifact evidence in `runs/<run>/artifacts.json`. A link is "stored", not "verified": whoever downloads the file runs `workflow.py artifact verify`.

Native Short and Video render only on Internal Hardware after the exact owner authorization and current claim. Verify actual available free local resources and reviewed dependencies; report missing capability rather than dispatching a remote provider or incurring a charge. Clip uses local AutoClip without a backend selection.

## Original animation
For art, motion and render use the [codevideo setup](../codevideo/README.md#setup). Its Node modules resolve the existing short skill dependencies. All four agents can read the style without installing anything. Assigned animated reference analysis (Short v7 01, Video v8 reference 01) needs a separate [Rea Video](../references/rea-video.md) installation, the Codevideo setup and GitHub write access. An explicitly no-reference topic needs no Rea Video installation. Gemini's voice stage reads the approved package, never the source/reference; v9 Clip uses the actual approved Pidailey AutoClip skill and its separate local requirements.
