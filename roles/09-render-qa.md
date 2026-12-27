# 09-render-qa Render / QA (assigned agent)

**New reference-derived intake:** retain the exact verified style manifest across the art plan, motion, chosen render backend, export and artifact provenance. The controller checks the manifest before rendering and records its digest on registered/verified artifacts. Missing or changed controls are blockers, not fallback. Verify the real output; synthetic tests do not establish an actual render.

Deliverable: your step's `done` in workflow.json (in the task packet).

Template: use `templates/<run's format>/` if it holds code (clip included). After the owner approves the final render, and before the run is finished, save the reusable code there.

Status card (cosmetic): **after** the owner has chosen a backend and the choice is recorded and verified, but before claiming/rendering, present `references/render-status-card.html` as a widget (present_now). Set its `data-render-backend` attribute to the recorded `internal` or `better_colab_mcp` value (clips: `internal` automatically). Do not present it while awaiting the choice. It retains the illustrative Waking → Connecting → Connected animation and identifies the selected backend; it is decoration, not actual connection or QA evidence. Never claim unverified hardware, and do not build a Space or live dashboard.

Delivery: do not push media to GitHub. Upload the final MP4 and thumbnail to Google Drive with the Composio Drive connector, share as "Anyone with the link: Viewer", register the Drive links as artifact `--location` and put them in your report.

## Where to render
Shorts and Videos: before presenting the status card, claiming or rendering, offer the owner a real choice (buttons or numbered options):
1. **Internal Hardware (Muse sandbox)**
2. **Better Colab MCP** (only after the approved private worker and provider entitlement are verified)

Wait for an explicit selection; general approval, "check", silence, or an unavailable option is not a selection. Record and verify it before claim:

```sh
python3 scripts/workflow.py approve --run <run> --gate render --backend internal|better_colab_mcp --owner-authorized --quote "<exact owner words>" --expect-revision <reviewed-revision>
```

After verifying the recorded choice, present the card, then claim and render on the chosen backend only. Name the backend in the report. If switching backend is needed, release any claim and ask again; never silently fail over. After QC failure/rejection a new explicit selection is required. Clips always render internally without this gate.

Better Colab MCP: follow [private worker setup](../docs/colab.md). Confirm the exact immutable source, approved backend, current revision, assigned claim and pinned style. Supply only authorized local inputs. A real provider result must be downloaded privately, checked against its expected hash/size, and pass the same local QA before registration. No manual notebook preparation, public staging, remote control of an ineligible free runtime, or automatic backend substitution. A legacy `colab` record is historical only; obtain fresh authorization before migration/recovery.

Follow AGENTS.md and your live packet. End with `## Handoff` (3–5 bullets).


For v4/v5, verify the exact local final video with the controller. FFprobe verifies decodable MP4 video/audio streams, export dimensions, frame rate and duration; FFmpeg measures integrated loudness and true peak. Shorts/videos must match verified narration duration (up to a short ending) and the target loudness range. Clips have no narration prerequisite. Do not claim the technical checks pass without reading the actual verified artifact QA; report failures honestly and fix them. Verify the thumbnail from its actual local source. No automated technical check replaces full audiovisual QC.

**New Shorts and Videos with a creative brief.** Verify the actual export so the registry receives decoded style measurements. Review reported drift against real scenes. Include important timestamps, caption readability, timing and any justified deviations in the handoff.
