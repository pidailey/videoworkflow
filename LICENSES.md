# Licenses & upstream sources

Bundled skills retain their upstream licenses. Keep this file and any LICENSE files
inside skill folders intact when redistributing. Workflow docs (README/AGENTS/
references) and the original skills `short` and `clip` are the owner's.

| Skills in this repo | Upstream | License |
|---|---|---|
| `yt_*` (4) | Jakeschincariol/youtube-agent-skill | MIT |
| `vyral_*` (4) | vyralcontent/content-skills | MIT (modified: promotional text removed) |
| `ffmpeg_skill` | kajisho5/ffmpeg-skill | MIT |
| `short` | Owner original (B2 watercolor model) | Owner — audio is mixed: CC0 and CC BY 4.0 (e.g. Kevin MacLeod; credit required). Check `skills/short/assets/b-audio-library/CREDITS.md` (restored by `scripts/fetch-assets.sh`; music not auto-fetched) per track |

External tools referenced but **not** bundled (install locally, own licenses apply):
rea-video (JuneYaooo/rea-video),
ffmpeg (LGPL/GPL depending on build), Gemini TTS (Google terms; free-tier quota applies).

Notes:
- Fonts/sprites/plates inside original skills are owner assets; check per-file credits before reuse elsewhere.

## Codevideo
Original drawing, motion, workflow and demonstration source. No reference frames, recordings or Rea Video source are included. Open Sans ExtraBold is restored separately from [Debian fonts-open-sans 1.11-2](https://deb.debian.org/debian/pool/main/f/fonts-open-sans/) under Apache-2.0. See the package copyright restored alongside the local font. The adapter imports the existing word alignment helper and uses the pinned short skill canvas dependency.

## Manual handoff provider icons

The ChatGPT, Gemini, Claude and Meta product favicons are provider-owned marks used only to identify corresponding external manual handoffs in the private assignment interface; this is not an endorsement, model integration, or claim of affiliation. Original artwork is retained or proportionally scaled without recoloring or cropping. Marks remain the property of their respective owners, are not covered by the repository's software license, and no external asset host is contacted at runtime.

- [gemini](https://www.gstatic.com/lamda/images/gemini_sparkle_4g_512_lt_f94943af3be039176192d.png) — official product site favicon, retrieved December 28, 2026.
- [chatgpt](https://chatgpt.com/cdn/assets/startup-v2/optimized/assets/favicon-48x48.7d42b2e65f.png) — official product site favicon, retrieved December 28, 2026.
- [claude](https://claude.com/icon.png) — official product site favicon, retrieved December 28, 2026.
- [Meta](https://about.meta.com/favicon.ico) — official site favicon; used locally for the Muse handoff, retrieved December 28, 2026.

## API provider directory icons

Provider-owned official site icons identify external dashboard links in the authenticated Console, not affiliation or integration status. The eleven local PNGs were prepared on December 29, 2026, from the sources below; no external asset host is contacted at runtime. All marks remain their respective owners’ property, outside this repository’s software license. Oracle Cloud is a text link only, not a reproduced mark.

- [Cloudflare](https://dash.cloudflare.com/favicon.ico) — 64×62 embedded PNG; source SHA-256 `5414bc6e4b3f6e10f99b5d37abf4420da4dcaece66f8f2c08e090e87267adbc5`, PNG SHA-256 `69b9c2942d7183475f509180e2bc20e134303c65de0fa1745368e9d769d73b9b`.
- [GitHub](https://github.com/favicon.ico) — 32×32 embedded PNG; source SHA-256 `2ee43237d196100210f1786e7b73b57cd140f6013c072c70dbdffd9e9bc695f8`, PNG SHA-256 `99f4edb33272b70febb8d210ee7d5244cff4fcc40c179b0baee58f56c0f7bef8`.
- [Composio](https://composio.dev/favicon.ico) — 48×48 embedded PNG; source SHA-256 `fcb74cde158c43fd80e0e22e024357fd382e351748af9f6a2cfb4bc1fcd42772`, PNG SHA-256 `d7e225571daa318c1a5a2572ca65cf7e358c87b08a227355a453f852f46fc40f`.
- [Google Cloud APIs](https://ssl.gstatic.com/pantheon/images/favicon.ico) — 32×32 embedded PNG; source SHA-256 `c062cef3a073f683e9961bd0b6ec538b2b5c8b976a70e8367bb7625779c81a93`, PNG SHA-256 `d7bd51f3352606c0576282087389be1f87e4dd948769c596914211899d31f853`.
- [YouTube](https://www.youtube.com/favicon.ico) — 16×16 embedded PNG; source SHA-256 `8bb1d0fa43a17436d59dd546f6f74c76dc44735def7522c22d8031166db8911d`, PNG SHA-256 `fb522efdff2f65a647c64368defa49e970418db88cce632fa5fde28be96f56f8`.
- [Discord](https://cdn.prod.website-files.com/6257adef93867e50d84d30e2/62fddf0fde45a8baedcc7ee5_847541504914fd33810e70a0ea73177e%20(2)-1.png) (linked from [official site](https://discord.com/)) — 32×32 embedded PNG; source SHA-256 `11848b5f1c8a7f294c6211c2f0d0dc83a8a28bfe1ef0829a8dacfdf475c5e5a2`, PNG SHA-256 `092c8111301c1a9a6bbf8a247bbb3b862d17ccf0ed04dc77ab930e9e87d76b5e`.
- [GoatCounter](https://static.zgo.at/favicon/favicon-32x32.png) (linked from [official site](https://www.goatcounter.com/)) — 32×32 embedded PNG; source SHA-256 `a8987191d5faddf413e0ae8d0e48cab6a79c67eb4ebf7d8da048878aa771439d`, PNG SHA-256 `ec24c969e4822b6e9494dd9fec78ae61539be925910830dc6d7fbe2924070ca8`.
- [PyPI](https://pypi.org/static/images/favicon.35549fe8.ico) — 32×30 embedded PNG; source SHA-256 `e1ac4fd303110a6002276947b833592cb9d390c3248cd87d9bcb9fe275b4a580`, PNG SHA-256 `b6f8750c8e45211d2567e8a693d0d5d9094c616399284ed2fc7149ee427c230e`.
- [vidIQ](https://vidiq.com/favicon.ico) — 32×32 embedded PNG; source SHA-256 `49c3c1783d5063c0cf762c005d3bd5e421b15bfff882f709410fa8621c75b33a`, PNG SHA-256 `5bebd7b22fcba358473d28a11c47056f34068c34f07956b94ee94b80dfec526a`.
- [UptimeRobot](https://uptimerobot.com/favicon.ico) — 48×48 embedded PNG; source SHA-256 `af10e266ea144e654575fe9feed8c40532390ae154da8c7c5bc0b93e5822445d`, PNG SHA-256 `5e341d07a368b4665648d21733d5d8ac2dace57ff5abd7f70624df0cbfc5d310`.
- [Neon](https://neon.com/brand/neon-logomark-dark-color.svg) — official dark-background color logomark from the [brand guidelines](https://neon.com/brand), locally rasterized at its original 64×64 dimensions without recoloring/cropping; PNG SHA-256 `04cb959e68c9555ab3dd9ad60bffb6f3cb6948a8034c88ae03f4b4124b69c8ee`.

## HEIF avatar decoder

`portal/worker/avatar-heif-vendor.js` wraps the unmodified `src/lib/libheif-without-unsafe-eval.js` from [heic-to 1.6.7](https://registry.npmjs.org/heic-to/-/heic-to-1.6.7.tgz), Hopper Gee, LGPL-3.0-or-later. Exact [packaged source commit](https://github.com/hoppergee/heic-to/tree/78345a3fcdb4a1d70d513fce2646aeff0127f7ba); decoder SHA-256 `75aaf03816c22f8cf40dbcaeb22bee83f2e1c5da4b7417577a7883b296348734`. Included libraries: [libheif 1.23.7](https://github.com/strukturag/libheif/tree/v1.23.7) and [libde265 1.0.16](https://github.com/strukturag/libde265/tree/v1.0.16). Build: `LIBDE265_VERSION=1.0.16 USE_UNSAFE_EVAL=0 USE_WASM=0 ../build-emscripten.sh ..` ([pinned build script](https://raw.githubusercontent.com/strukturag/libheif/v1.23.7/build-emscripten.sh)). The separate, replaceable same-origin decoder has no warranty; compatible modified builds are permitted without reverse-engineering restriction. The public `/avatar-heif-license.txt` route supplies exact source/build links, upstream notices and full LGPL/GPL license texts. Original images remain local to the browser; no remote decoder or CDN.

## Website typography

[Google Sans](https://github.com/googlefonts/googlesans), Copyright 2025 The Google Sans Project Authors, SIL Open Font License 1.1. Unmodified official Google Fonts v77 WOFF2 variable subsets (400–700), Latin, Latin Extended, Bengali and Devanagari, retrieved from [Google Fonts](https://fonts.googleapis.com/css2?family=Google+Sans:wght@400..700&display=swap). Both Workers serve identical pinned bytes, the original OFL notice at `/fonts/google-sans-license.txt`, and immutable content-addressed same-origin routes. Other scripts use the native sans-serif fallback; code and technical monospace remain intentionally distinct. No third-party font requests occur at runtime. See the exact source URLs and content SHA-256 in each Worker’s `google-sans.js`.
