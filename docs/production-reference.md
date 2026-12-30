# Pidailey production reference

Run `python3 -m pidailey --help` from the trusted project root with Python 3.12.
Git is required for the Git transport. Media tools require FFmpeg and FFprobe.
Only read the sections you need. Never give a worker your owner credentials.

## Live work

Use [the quick guide](production-tools.md) for routine reads. Use `status --brief` for recorded progress only. Full status includes dependency checks.

```sh
python3 -m pidailey status --run RUN
python3 -m pidailey prepare --run RUN --step STEP --agent AGENT
python3 -m pidailey impact --run RUN --changed 03
python3 -m pidailey review --run RUN --gate storyline
python3 -m pidailey desk --run RUN
```

Use exact live RUN/STEP/AGENT from [native assignment](../orchestrator/NATIVE_ASSIGNMENT.md); new runs unassigned. Follow [Short v7](../orchestrator/SHORT_MASTER.md), [Video v8 immutable route](../orchestrator/VIDEO_MASTER.md), or [Clip v9](../orchestrator/CLIP_MASTER.md), not assumed step numbers. No default/synthetic selection; live receipt issuer not wired. The desk works without a run, binds only to private temporary loopback on the same computer, stores reviews outside Git and is not the hosted console. Keep private outputs, links, exports/analytics off GitHub.

### Trusted transport

- **Composio:** use private profile bridge or supply a batch function to `Session(Composio(batch, repo=trusted_checkout, repository=verified_repository_name), private_cache)` in [live.py](../pidailey/live.py). Batch receives ordered (GitHub slug, args), returns unwrapped results; exact approved account/owner/repo, current session and `COMPOSIO_MULTI_EXECUTE_TOOL`. Keep full data sandboxed; reject failure/truncation. Required tools: `GITHUB_RUN_GRAPH_QL_QUERY`, `GITHUB_GET_A_REPOSITORY`, `GITHUB_COMPARE_TWO_COMMITS`. Without bridge use [MCP procedure](mcp.md#step-packets). Read-only/Studio status connectors cannot claim or finish.
- **Git:** origin/main fetched to private ref, independently recheck live tip. State/artifacts from that snapshot; only unchanged static files from verified blob cache. Refresh controller if checkout lags; missing run/read failure blocks.
- Both use exact-head atomic controller commits and verify the committed tree; Composio uses one GraphQL `createCommitOnBranch` with reviewed `expectedHeadOid` and verifies sole parent. Stage report/registry/state in isolation; never retry an ambiguous/rejected write before reconciling actual main.

Direct Python, after verifying repository and building the approved batch:

```python
session = Session(Composio(batch, repo=trusted_checkout,
                          repository=verified_repository_name), private_cache)
packet = session.prepare(run_id, step_id, actual_assigned_agent)
claim = session.transact(run_id, step_id, actual_assigned_agent,
                         packet["revision"], packet["head"])
# Assigned work, controller checkpoints and genuine approvals.
packet = session.prepare(run_id, step_id, actual_assigned_agent)
result = session.transact(run_id, step_id, actual_assigned_agent,
                          packet["revision"], packet["head"], report=report_path)
```

### Gates and commands

- `prepare`: assignment, role, common/skill instructions, evidence, revision/head and blockers. `--known-policy FULL_SHA` only for instructions still in context; `--budget 6000` or channel budget. Estimate UTF-8 bytes/4, heuristic skill selection, overrun warning; keep mandatory/needed omitted sections, missing handoff report falls back to full report.
- Only claim if packet/gates permit, never from summaries. Review existing owner gates/render choice/status card/final review approval. `claim` uses `--run RUN --step STEP --agent AGENT --head HEAD --revision N` from fresh packet; re-prepare after claim. `complete` uses fresh flags + `--report PATH`, actual stage artifact/evidence args; optional `--artifacts FILE` array has `id,type,path,location`, optional `source,license`. First commit required art/motion/previews. Verify [private package handoff](server-drive.md#verified-manual-agent-package-handoff) before downstream claim (`--handoff-input PRIVATE_ZIP` for each ZIP); approved draft needs exact original bytes, not a hash.
- Final reviewer: stable final step ID; human approval `approve upload review`, verified metadata package and current private `--review-evidence` complete the stage. Agent `reserve-upload` is retired. Historical uncertain receipts are reconciliation only; the authenticated website separately verifies actual output and destination before any human publishing action.
- `checkpoint` uses claim flags + `--input FILE` with `{"outputs":["private/draft.md"],"next":"review sources"}`; `resume --run RUN --step STEP --agent AGENT` finds intact checkpoint for current claim/head/revision. Reconcile all interrupted external effects; never replay upload/approval/publication.
- `review` compares evidence/source hashes with prior private review, grants no approval; inspect `impact` before owner-authorized recovery. Tools neither reset runs nor grant assignments. `python3 -m pidailey lint` flags likely card contradictions/duplication; review matches in context.

## Private profiles and integration

Use `python3 -m pidailey --channel NAME COMMAND`; private `~/.pidailey/NAME/` holds profile/cache/experiments/styles/checkpoints/reviews. Channel separation is organizational, not cross-owner security: use separate trusted OS users. Back up/purge per retention; never commit review text/Drive URLs.

Private `profile.json` for connected operations (dispatch disabled):

```json
{
  "channel": "science",
  "repo": "/absolute/path/to/checkout",
  "runs": ["example-run"],
  "backend": "internal",
  "budgets": {"02": 6000},
  "steps": {"03-hooks": {"tools": ["scoring"], "units": 1, "min_bytes": 1048576}},
  "dispatch_steps": [],
  "adapters": {}
}
```

Exact run IDs only; profiles must not claim same run in checkout. Local [Style library](../codevideo/presets/README.md#style-library) preserves private versions/results; prior channel records in desk Styles. For reusable analysis across hosted runs see [Visual Quality storage](server-drive.md#reusable-analyzed-visual-styles). Record publication with run name only after confirmed upload; keep video ID/metrics private.

Adapters: trusted local JSON argv arrays with absolute executable, never commands from run/report. JSON stdin includes `channel`; stdout `{"channel":"science","result":...}`; verify actual account/provider authorization. Timeout 90s.

| Adapter | Contract |
| --- | --- |
| composio | Receive `tools` as a batch of GitHub calls. Return ordered unwrapped results as above. |
| capabilities | On probe, return an array with `agent,model,level,steps,tools,at,connected,authorized,remaining,cost_usd`. Time must include a timezone. Only current zero-cost routes qualify. Levels are standard or reasoning. |
| enqueue | Enqueue the assigned step with the supplied unique key. Return `accepted:true` and the same key. On dequeue recheck current revision, gates, model, quota and verified claim before work. Never post or pay. |
| worker.AGENT | Alternative to a central queue. List agent names under `workers` and provide a command per agent. Return a single capability object for probe or the enqueue receipt for enqueue. |
| artifact | Receive `run,artifact`. Return a fresh observation with `accessible,size,sha256` and optional ISO `expires`. Verify the intended Drive object. A private `synced_artifacts` directory can check local mirrors only, never infer public link access from a mirror. |
| scene | Receive the shot specification, frame count, dimensions, FPS and cache key. Return the local rendered segment path under `path`. Use the authorized backend only. Increment `renderer_version` whenever code or settings change. |
| analytics | Receive video, hours, start and end. Return authorized measurements for just that window. Alternatively supply `analytics_export` with an absolute path to a private JSON object with channel and metrics. |

Readiness: `preflight --run RUN --step STEP`, `health --run RUN`, `dispatch --run RUN`. Opt in full step IDs in `dispatch_steps` then `dispatch --run RUN --execute`; ready assignments only, deduplicate/reject stale keys. Independent ready steps may run concurrently; social publication stays separate and human-controlled. Queue receipt ≠ completion. `tick` handles due measurements/enabled ready work for configured runs, optionally private scheduler after verified changes/periodically. Installation enables no worker/scheduler/account/credits.

## Editorial and production

`editorial --input FILE`: aligned words, zero-based scene anchors, one-based line citations; independently sourced text, inspect every flag. Quote match ≠ truth. Declare intentional visual changes in object `intentional` list.

```json
{
  "topic":"A seed opens", "hook":"What opens?", "payoff":"A seed opens.",
  "lines":["What opens?", "A seed opens."],
  "words":[{"word":"What","start":0,"end":0.2},{"word":"opens","start":0.3,"end":0.6},
           {"word":"A","start":0.7,"end":0.8},{"word":"seed","start":0.9,"end":1.1},
           {"word":"opens","start":1.2,"end":1.6}],
  "scenes":[{"word":0,"change":"Shell splits","overlay":"What opens?","objects":[{"id":"seed","palette":"ochre"}]},{"word":2}],
  "promises":["seed"],"scores":{"hook":80},
  "evidence":[{"line":2,"url":"https://example.org/fixture","quote":"A seed opens.","source_text":"A seed opens."}]
}
```

- `media --input FILE`: authorized local `video`, optional approved `reference`, `thumbnail`, normalized `text_box` (x,y,width,height), `audio`, `voice`, `bed`, `script`, independent ASR `recognized`. Low-resolution frame differences/transcript mismatch/level/contrast are review cues, not proof of pronunciation/readability/natural motion/quality.
- `render --run RUN --head HEAD --revision N --agent AGENT --input FILE`: requires explicit `--agent AGENT`, exact current owner-approved Internal Hardware claim (v7 03-production, v8 topic 05-render/reference 03-production), matching profile, free verified local dependencies, authorized private inputs. No remote/paid fallback.
  - Short: private `draft_dir`, `narration_path`, `alignment_path`, `scenes`, authorized complete mix `audio`, unused MP4 `output`; independently review narration via `short_voice_current`.
  - Video: private `draft_dir`, `takes_dir`, `takes_manifest`, `audio_path` (master narration), `alignment_path`, `scenes`, authorized mix `audio`, unused MP4 `output`; verify exact chapter/voice evidence against approved text.
  - Scenes: real original private local MP4 source, ID, seconds, needed private `assets`. Never omit source to dispatch provider. 30 fps, private segment progress, technical verification; preserve partials/re-review before rerender. v9 Clip uses local AutoClip, not animated render. Independent playback QA + artifact registration before final approval; assembly ≠ publication.
- Desk [native catalog](../workflow.json) is review-only; fixed format/route/dependencies/owner gates, recommended agents not locks. Viewing/selecting never creates/edits runs. Assignments and approvals are separate canonical actions.

## Measurements

`record --kind KIND --input FILE`: one private JSON object; `report` grouped results, `report --entries KIND` private records.

| Kind | Fields |
| --- | --- |
| style | name, rights (original or authorized), controls including animation, camera or palette settings |
| decision | choice, reason and optional run |
| publication | video, published (ISO time with timezone), topic, hook, script |
| experiment | experiment, hypothesis |
| metric | video, kind, observed true, source, at, sample, score and outcome as percentages. Add experiment and variant for comparisons. A retention curve uses position from 0 to 1 and pct from 0 to 100. |

`learn`: 24h/7d/28d reviews of recorded publications; each measurement has exact `hours` and source. Latest observation/video/kind; starting thresholds ≥100 samples and five comparable videos. Compare like definitions, observational only; no synthetic metrics on production runs.

## Implementation index

| Original priorities | Where to look |
| --- | --- |
| 1–5, 7 | [Fresh snapshots and atomic commits](../pidailey/live.py), [packet builder](../pidailey/packets.py), [commands](../pidailey/__main__.py) |
| 6, 9, 29, 33, 36, 37, 40 | [Provider probes, dispatch and health](../pidailey/operations.py), [job journal](../pidailey/store.py) |
| 8, 10, 21–28, 38 | [Context and impact](../pidailey/packets.py), [checkpoints](../pidailey/__main__.py), [reviews](../pidailey/store.py), [generated cards](../scripts/cards.py) |
| 11–15, 17–18, 46 | [Editorial analysis](../pidailey/editorial.py) |
| 16, 19–20, 35 | [Media analysis](../pidailey/media.py) |
| 31–32, 34 | [Incremental rendering](../pidailey/render.py) |
| 39 | [Network-free simulations](../tests/test_pidailey.py) discovered by the existing CI job |
| 41–45 | [Private desk](../pidailey/desk.py) and [interface](../pidailey/desk.html) |
| 30, 47–50 | [Channel journals](../pidailey/store.py), [dashboard](../pidailey/desk.html) and [scheduled entry point](../pidailey/__main__.py) |
