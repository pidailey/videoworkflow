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

Replace RUN with a live run, STEP and AGENT with its verified current assignment. New runs start unassigned; follow [native assignment](../orchestrator/NATIVE_ASSIGNMENT.md). If the current run is new Short v7, read [Short master](../orchestrator/SHORT_MASTER.md); for v8 Video follow the [immutable route/master](../orchestrator/VIDEO_MASTER.md), for v9 Clip the [Clip master](../orchestrator/CLIP_MASTER.md). Use actual schema-specific designated locks rather than assuming old numerical IDs. Live receipt issuer is not wired; no synthetic or default selection. The desk also works without a run. Its address
is private and temporary. Open it on the same computer. It binds only to
loopback and saves script reviews outside the repository. It is separate from
the hosted console. Keep private output, links, exports and analytics off GitHub.

- In Composio, supply a connected batch bridge in the private profile below or
  pass a batch function to `Session(Composio(batch, repo=trusted_checkout, repository=verified_repository_name), private_cache)` in
  [live.py](../pidailey/live.py). Each call receives a list of (GitHub slug,
  arguments) pairs for this repo and returns ordered, unwrapped response data.
  Bind the approved account, owner and repo, supply the current session and run
  the batch with `COMPOSIO_MULTI_EXECUTE_TOOL`. Reject failed or truncated
  results. Keep full data in the execution sandbox. A bridge with the verified
  canonical repository name can claim and complete through the same controller:
  the single GitHub GraphQL `createCommitOnBranch` transaction requires the
  reviewed `expectedHeadOid`, verifies the returned sole parent, and checks the
  exact committed file tree. The bridge must support `GITHUB_RUN_GRAPH_QL_QUERY`
  `GITHUB_GET_A_REPOSITORY`, and `GITHUB_COMPARE_TWO_COMMITS`; read-only connections cannot claim or finish.
  If a write is rejected or its result is ambiguous, reconcile the actual main
  before retrying. With no bridge, follow the existing MCP procedure.
  For direct Python use, after constructing the approved batch callback and
  verifying the exact repository identity, use the same entrypoint (private
  paths and actual assignment, never a guessed agent):

  ```python
  session = Session(Composio(batch, repo=trusted_checkout,
                            repository=verified_repository_name), private_cache)
  packet = session.prepare(run_id, step_id, actual_assigned_agent)
  claim = session.transact(run_id, step_id, actual_assigned_agent,
                           packet["revision"], packet["head"])
  # Perform assigned work, required controller checkpoints and genuine approvals.
  packet = session.prepare(run_id, step_id, actual_assigned_agent)
  result = session.transact(run_id, step_id, actual_assigned_agent,
                            packet["revision"], packet["head"], report=report_path)
  ```
  The example covers stages with a report; use the stage's actual artifact and
  evidence arguments when required. Only claim when the packet gates permit it.
  A status-only Studio connector cannot change canonical workflow state; stop
  and report the missing write transport instead of declaring completion.

- For an authorized Git checkout, the command uses origin/main. It fetches into
  a private Git ref and checks the actual remote tip again. State and artifact
  registry always come from that snapshot. Unchanged static content may come
  from the verified blob cache. The checkout can lag behind main. Refresh the
  installation if the controller differs. A missing run or failed read blocks work.
- `prepare` returns the assigned packet, role, common instructions, skill sections,
  evidence pointers, revision, head and blockers. Pass `--known-policy FULL_SHA`
  only for instructions still in context. Use `--budget 6000` or set a channel
  budget. Estimates use UTF-8 bytes divided by four. An overrun is a warning.
  Keep mandatory context. Follow omitted skill headings if needed. A missing
  handoff falls back to the entire report. The skill selector is heuristic.
- Summaries never grant a claim. Follow the existing owner gates, render choice,
  status card and upload confirmation. With either trusted transport, `claim` takes
  `--run RUN --step STEP --agent AGENT --head HEAD --revision N` from the fresh
  packet. Re-prepare after claiming. `complete` takes the same fresh flags and
  `--report PATH`. Optional `--artifacts FILE` is an array of objects containing
  `id,type,path,location` and optional `source,license`. Use authorized local
  copies and the existing Drive rules. Commit any required art, motion or preview
  dependencies first. The controller stages and verifies report, registry and
  state in isolation before a single exact-head atomic commit. It never retries
  an ambiguous write. Reconcile on main before retrying. Controller evidence-bound state; claims require an actual trusted assignment and reviewed revision. `pidailey render` requires explicit `--agent AGENT`.
- Immediately before an authorized upload, the assigned human-supervised uploader
  can use `reserve-upload --run RUN --head HEAD --revision N --agent AGENT`
  in the shared private channel journal. This requires the actual schema-specific claimed upload (v7 04, v8 topic 06/reference 04, v9 02) and live final evidence. A previous reservation for those bytes blocks another attempt.
  It never sends media. Always reconcile against the actual channel, especially
  across separate instances that do not share a journal.
- `checkpoint` takes the claim flags plus `--input FILE` with
  `{"outputs":["private/draft.md"],"next":"review sources"}`. Use
  `resume --run RUN --step STEP --agent AGENT` to find an intact checkpoint for
  the current claim, head and revision. Interrupted external effects always
  need reconciliation. Never replay upload, owner approval or publishing.
- `review` compares the current evidence with the previous private review of
  that gate, including source hashes. It grants no approval. Inspect `impact`
  before an owner-authorized controller recovery. The tool never resets a run or grants assignment.
- `python3 -m pidailey lint` checks generated cards and flags likely rule
  contradictions and duplication. Review matches in context.

## Private profiles and integration

Use `python3 -m pidailey --channel NAME COMMAND`. Private records default to
`~/.pidailey/NAME/`. Each channel has its own profile, cache, experiments,
styles, checkpoint and review data. Use a separate trusted OS user for different
owners. This is organizational separation within one account. Back up and
purge the private directory according to your retention policy. A local review
can contain script text and Drive URLs. Never commit it.

Create a private `profile.json` in that directory for connected operations.
This example deliberately enables no dispatch.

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

Use exact run IDs. Separate profiles must not claim the same run in a checkout.
Use the [Style library](../codevideo/presets/README.md#style-library) for independent controls, private versions and measured results. Prior channel records remain available through the private Styles tab. Use the publication command with the run name after confirmed upload. Keep the video ID and metrics private.
Use only trusted local executables. Each adapter value is a JSON argv array
beginning with an absolute executable. The tools never interpret a command from
a run or report. Read a JSON request containing `channel` from stdin and return
`{"channel":"science","result":...}` on stdout. Keep authorization on the
provider side and check the actual account. The adapter timeout is 90 seconds.

| Adapter | Contract |
| --- | --- |
| composio | Receive `tools` as a batch of GitHub calls. Return ordered unwrapped results as above. |
| capabilities | On probe, return an array with `agent,model,level,steps,tools,at,connected,authorized,remaining,cost_usd`. Time must include a timezone. Only current zero-cost routes qualify. Levels are standard or reasoning. |
| enqueue | Enqueue the assigned step with the supplied unique key. Return `accepted:true` and the same key. On dequeue recheck current revision, gates, model, quota and verified claim before work. Never post or pay. |
| worker.AGENT | Alternative to a central queue. List agent names under `workers` and provide a command per agent. Return a single capability object for probe or the enqueue receipt for enqueue. |
| artifact | Receive `run,artifact`. Return a fresh observation with `accessible,size,sha256` and optional ISO `expires`. Verify the intended Drive object. A private `synced_artifacts` directory can check local mirrors only, never infer public link access from a mirror. |
| scene | Receive the shot specification, frame count, dimensions, FPS and cache key. Return the local rendered segment path under `path`. Use the authorized backend only. Increment `renderer_version` whenever code or settings change. |
| analytics | Receive video, hours, start and end. Return authorized measurements for just that window. Alternatively supply `analytics_export` with an absolute path to a private JSON object with channel and metrics. |

Use `preflight --run RUN --step STEP`, `health --run RUN` and
`dispatch --run RUN` to inspect readiness. For connected execution opt in by
listing full step IDs in `dispatch_steps`, then use `dispatch --run RUN --execute`.
Only ready assignments are dispatched. Each worker must deduplicate keys and
refuse stale work. Agents can start independent ready steps concurrently.
The designated upload stage stays manual. Queue receipt means accepted, never finished.
`tick` processes due measurements and enabled ready work for configured runs.
A private scheduler can invoke it after verified changes or periodically.
No worker, hosted scheduler, provider account or credits are enabled by installation.

## Editorial and production

`editorial --input FILE` uses aligned words, zero-based scene word anchors and
one-based line citations. Supply independent source text and inspect every
flag. Matching a quote cannot establish truth. Declare intentional visual
changes in an object's `intentional` list. Example input follows.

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

- `media --input FILE` accepts local `video`, optional approved `reference`,
  `thumbnail` and normalized `text_box` (x, y, width, height), `audio`,
  `voice`, `bed`, `script` and an independent ASR transcript in `recognized`.
  Use only authorized media. Low-resolution frame differences, transcript
  mismatches, level comparisons and contrast are review cues. They cannot
  certify pronunciation, readability, natural motion or editorial quality.
- `render --run RUN --head HEAD --revision N --agent AGENT --input FILE` requires the exact current owner-approved Internal Hardware claim (Short v7 03-production, Video v8 topic 05-render or reference 03-production) and matching local profile. Verify actual free available local dependencies and authorized private inputs. No remote provider or paid fallback. For Short supply private `draft_dir`, `narration_path`, `alignment_path`, `scenes`, authorized complete audio mix `audio` and unused MP4 `output`; independently review actual narration via `short_voice_current`. For Video supply private `draft_dir`, `takes_dir`, `takes_manifest`, `audio_path` (master narration), `alignment_path`, `scenes`, authorized mix `audio` and unused MP4 `output`; verify exact chapter/voice evidence against the approved source. Scenes require actual original private local MP4 source, ID and seconds, plus any needed private dependencies in `assets`. Never omit source to dispatch a provider. Current assembly uses 30 fps, with private segment progress and actual technical verification; preserve partial outputs and re-review before rerendering. Clip v9 uses local AutoClip, not this animated render. Complete actual independent playback QA and artifact registration before final approval; successful assembly is not publication.
- The desk displays the selected exact current [native format catalog](../workflow.json) for review only. The format, route, stage dependencies and owner gates are fixed; recommended agents are not assignment locks. viewing or selecting a graph never edits it or creates a run. Actual assignments and owner approvals remain separate canonical actions.

## Measurements

Use `record --kind KIND --input FILE` for one private JSON object. Use
`report` for grouped results or `report --entries KIND` for private records.

| Kind | Fields |
| --- | --- |
| style | name, rights (original or authorized), controls including animation, camera or palette settings |
| decision | choice, reason and optional run |
| publication | video, published (ISO time with timezone), topic, hook, script |
| experiment | experiment, hypothesis |
| metric | video, kind, observed true, source, at, sample, score and outcome as percentages. Add experiment and variant for comparisons. A retention curve uses position from 0 to 1 and pct from 0 to 100. |

`learn` prepares 24-hour, 7-day and 28-day reviews for recorded publications.
Supply the exact `hours` and source for each measured row. The estimator uses
the latest observation per video and kind, at least 100 samples per observation
and five comparable videos. These are conservative starting parameters.
Only compare like-for-like outcome definitions. Treat all results as
observational. No synthetic measurements are created on production runs.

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
