# Private canonical assignment receipt issuer

`orchestrator/issuer.py` is a server-side integration helper, not a service,
CLI, API endpoint or provider connection. The native v5 controller is the
canonical authority. This helper is exclusively for the separate automated
capability mode; manual external handoffs use the trusted publisher described
in [native assignment](NATIVE_ASSIGNMENT.md), never this provider proof.
New layers always start Unassigned. The legacy
`--owner-authorized` flag is the controller's exact administrative
authorization evidence; it is not a separate portal user role. Current Full,
approved access is necessary to authorize a selection, but is not itself a
native approval or provider capability.

## Integrate privately (not configured)

The trusted host must use its authenticated private account identity and a
reviewed account-specific local worker profile. Do not accept a profile,
account ID, proof, adapter path or callback from a browser/SDK. The profile
reuses the existing absolute-argv subprocess adapter contract in
[production reference](../docs/production-reference.md#private-profiles-and-integration).
In addition to `channel`, it needs a private
`orchestration_account_id` matching the trusted
`ORCHESTRATION_ACCOUNT_ID`, an explicit `workers` roster,
`adapters.worker.<canonical agent name>` and `issuer_models` mapping
agent names to exact reviewed model IDs. No default worker, model, fallback
or automatic trial. Review/lock the adapter executable and its dependencies;
run it under a private least-privilege account, not in a public Web Worker.
The existing `steps` settings specify required level, execution units and tools.

The private authority resolver passed as `read_authorization(scope)` must
independently read the actual current authenticated account/session and
persisted explicit selection, plus the separately confirmed native intent
and current canonical Git head/revision. It is not a request echo. Return
the exact verified scoped fields: `account_id,run_id,assignment_id,agent_id,
source_head,source_revision,input_digest,owner_quote_sha256`; plus
`access:"full",status:"approved",confirmed:true,account_revision,
selection_revision,authorized_until` (UTC epoch seconds). Account and
selection revisions must be real and current. Native intent digest is
distinct from the shadow snapshot input digest. The resolver must bind the
actual reviewed native intent to the explicit account selection, not simply
equate the digests. Deny if any source, session, account, selection or explicit
review is missing, expired or changed. No raw user-controlled callback or
synthetic provider result in a production resolver.

`issue_controller_receipt(...)` requires clean exact reviewed native checkout,
current pending v5 step, exact head/revision and quote, and reads the private
authority twice around the selected worker's existing metadata `probe`.
The trusted probe must obtain actual provider-side account authorization,
connected status, eligible exact model, supported step and tools, level,
measured positive remaining execution units, observed zero cost and timestamp.
Unknown/nonzero costs, stale/malformed data, missing capability, account/role
downgrade or changed selection deny. Do not send arbitrary prompts or media
to infer capability; use authorized provider metadata/explicitly authorized
bounded verification for the exact step. No paid fallback or key rotation.

The helper signs the precise `pidailey-controller-assignment-v1` payload with
the privately configured `ORCHESTRATION_AUTH_SECRET`, scoped to the verified
account/current source/intent/capability evidence. TTL is at most five minutes,
and no later than the provider-observation or authorization expiry. Keep the
receipt in private bounded storage outside Git and pass it server-to-controller
via the existing native `assign --receipt-file` flow. Never return the token,
secret, account IDs, quote, raw probe or provider credentials to browser/UI,
logs or public Git. The trusted caller must recheck the admin/selection fence
immediately before canonical assignment CAS, not rely indefinitely on a minted
receipt; the native controller revalidates exact head/revision/digest/signature.
Keep upload, evidence, approval and publication gates independent. A receipt
does not start or complete any work.

## Provider prerequisites

No real provider adapter, trusted authority resolver, worker scheduler or
provider credential is configured here. The legitimate operator must provide
an authorized private runner and explicit account/model/entitlement for the
selected agent. Google Gemini uses an [AI Studio Gemini API key](https://ai.google.dev/gemini-api/docs/get-started)
and verified current free eligibility/quota; ChatGPT uses an
[OpenAI project API credential](https://platform.openai.com/overview) with
verified eligible zero-cost execution units; Claude uses a
[Claude Developer API credential](https://platform.claude.com/docs/en/get-api-key)
or its supported private workload identity, with verified workspace limits.
A subscription, social sign-in, mere API-key presence or model list is not
proof of usable zero-cost quota. Muse/Subhajit is an actual authenticated
human/workstation handoff, not automatically a model. Do not impersonate a
provider, route around limits or incur charges. The disabled FCC benchmark is
not a production agent. If real verification is unavailable, remain blocked.

Synthetic regression only:
`python -B -m unittest discover -s tests -p test_assignment_issuer.py -v`.
