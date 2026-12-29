# Existing Colab MCP approval (retired for new selection)

> This historical receipt path applies only to existing v6 runs with an actual previously verified approval. New Short v7 uses its owner-run [approved backend and private evidence procedure](colab.md); no automatic provider fallback.

Only previously recorded approvals may use `better_colab_mcp`. Do not create any new approval for it; Clips remain internal. [Render gate](../roles/09-render-qa.md) applies before claim, execution and artifact registration. New `colab` approvals use the restored owner-run notebook documented in [Google Colab](colab.md).

## Private setup

Use the pinned Better Colab MCP source at [b9e8fc254af561336142949885dd65b7222cc85a](https://github.com/404F0X/better_colab_MCP/tree/b9e8fc254af561336142949885dd65b7222cc85a). Verify the actual upstream revision, supported Windows Edge, Python 3.13+ and uv, local renderer dependencies and a manually authenticated dedicated Google runtime. Keep the private same-host worker and its authorized browser session local; never copy credentials or browser profiles into Git, Colab code, the portal or Cloudflare.

The requested accelerator is only the normal free-tier T4; availability is not guaranteed. Confirm provider entitlement and permissions before connecting. The [official Colab FAQ](https://research.google.com/colaboratory/faq.html) prohibits remote control of managed free runtimes without positive compute-unit balance. Do not bypass this, buy a subscription or compute units, use paid GPUs, or claim zero-cost/GPU availability from setup or tests. Live activation is blocked while no policy-permitted free route and connected eligible host are verified; this repository ships no verified production GPU connection. If unavailable, report the blocker; do not silently switch to Internal Hardware.

## Production

After the recorded render choice and exact assigned claim are verified, use the native runner with the trusted private profile (`backend: "better_colab_mcp"`):

```sh
python3 -m pidailey render --run RUN --head SHA --revision N --agent AGENT --input FILE
```

First run locally with `{"narration":"/private/verified.wav","plan_only":true}`. This returns the bounded exact committed bundle manifest with paths, sizes, SHA256s and manifest digest, without contacting MCP or transferring data. A real invocation requires unused local MP4 `output` and a separate `transfer_authorization` object with `confirmed:true, quote, run, head, revision, manifest_sha256` matching the reviewed plan and actual explicit owner permission.

Private same-host profile: `backend:"better_colab_mcp"`, `better_colab_mcp:{enabled:true,checkout:"absolute reviewed upstream checkout",timeout_seconds:1800}`, and a reviewed absolute-argv `adapters.better_colab_entitlement` metadata verifier. The adapter must verify actual current free provider-permitted remote-control entitlement, positive FREE compute units, T4, zero additional charge, dedicated runtime identity and exact dependency manifest, and sign the exact source/run/manifest scope with the private `PIDAILEY_BETTER_COLAB_ENTITLEMENT_SECRET`. Never create a synthetic or manually signed entitlement to override policy. **The source-reviewed eligibility catalog is empty: production remote execution is disabled, independent of local preference/credentials.** No live route, login, runtime or supported free automation has been verified. Do not purchase or upgrade.

If a future legitimate source-reviewed free route is available, use a dedicated authenticated OS user and pinned MCP environment. Preinstall the reviewed lock-matched dependencies, fonts and authorized assets in the private runtime `/content/pidailey-render-deps` plus exact `runtime-id` and complete bounded `dependency-manifest.json` ({version:1,files:[{path,size,sha256},...]}). The worker checks each actual installed file, identity, T4 and dependency hash before upload, then validates again inside the job. No auto install or Drive fetch, no automatic browser login or Connect/consent click. Prior to dispatch the real runtime must already be connected through the authorized dedicated browser.

The same local trusted MCP stdio session uploads only the exact bounded private ZIP, launches one exclusive attempt with independent PID/start proof and bounded poll/cancel, verifies returned SHA/size, then performs actual local FFmpeg and export QA. No blind retry of an ambiguous launch. An interrupted job requires reconciliation; runtime shutdown is not automatically requested or claimed. The signing key `PIDAILEY_BETTER_COLAB_PROVENANCE_SECRET` stays on the trusted worker/controller only. Final video verification uses `workflow.py artifact verify ... --render-provenance /private/provenance.txt`. The exact HMAC receipt is private; public registry records only provenance/manifest digests, with current claim/approval/source ancestry checked. No verified provenance can be created by supplying raw JSON. Only synthetic local tests were performed.

Use the exact current source, run, reviewed revision, assignment, claim and owner-selected backend. Bind the same reference manifest and style/motion/caption inputs across both rendering backends. Send only authorized private inputs to the trusted worker. Verify retrieved bytes and actual local audiovisual/technical QA, then register and verify artifacts using the existing controller. Never treat a connection/status card or synthetic test as a render result. Drive remains an authorized artifact delivery/storage path, not a notebook broker.
