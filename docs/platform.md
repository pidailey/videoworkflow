# Pidailey platform

Pidailey is a private workflow and service platform. The native Video controller (Short v7, Video v8 and Clip v9) remains a first-class service; its approved scripts, external-agent assignments, private handoffs, exact creator ownership and publishing gates are unchanged. The other fifteen existing domains retain their shared, versioned pipeline controller. Neither type is an automatic AI provider dispatch.

## Execution boundaries

- **[Services](platform-services.md)** are deterministic, bounded work that does not require an AI API. A job is private to the verified account that requested it. Dependencies, inputs, outputs, approvals and execution status are recorded by the service engine, not inferred from a UI label. No arbitrary commands, provider credentials, unrestricted URLs or external side effects are accepted as free-form service parameters.
- **Workflows** use their existing verified assignment, lifecycle and artifact contracts. Agents read only their own assigned packet, never create or delete production runs, and cannot treat a service job as a native production run or final approval.
- **[Files](platform-files.md)** use owner-scoped metadata and private bytes. A recipient grant is application-scoped and revocable; no public link or Drive ACL expansion occurs automatically. Native Video artifacts continue using their separate verified run-instance mappings and private provider handoff.
- **[Model runtimes](ai-gateway.md)** are optional. Model catalog entries describe real model IDs and licenses, not a claim of local installation or a paid API entitlement. Console runtime registrations must be verified by their approved private runtime broker. The separately authorized desktop SDK can use a preinstalled local Ollama model or an explicit, operator-owned hosted key with fresh role and charge/data-transfer consent. Paid inference is never a fallback. Ordinary service jobs require no model.
- External operations such as sending email, changing GitHub or Shopify, uploading video, and publishing still require independently authorized provider scope and their existing approvals. A catalog entry is not an execution receipt.

## Roles and identity

| Platform role | Scope |
|---|---|
| User | Default for verified general accounts: own workspace, permitted workflows, service jobs and private files. |
| Admin | User capabilities plus technical resource/API views and supported configuration within assigned scope. No Admin promotion or removal. |
| Owner | The sole independently verified linked account; Admin capabilities plus explicit Admin grant/revocation. |

Platform role does not grant ownership of another account’s run or file. Existing native workflow access grants are independently enforced and remain on legacy API responses for older clients; they are not platform role labels and never automatically grant Admin. Pending and revoked identities remain restricted. A technical maintenance master credential cannot delegate Owner authority. A missing or stale authorization record cannot grant privileged access. State-changing requests require the verified server identity, reviewed revision where applicable, explicit consent where required, and same-origin protections.

## Release checks

Use the exact immutable candidate source and target the existing Console, Workflow and orchestration workers. Verify role and account isolation, owner-only grants, private output/file access, deterministic results, replay/revision handling, schedule enablement and honest provider availability. Check existing native and generic run lifecycles, handoffs and QA; no real account data, credentials, or external operations in test fixtures. Run the packaged entrypoints before deploying, apply only additive reviewed migrations, verify live route and version readback, and publish a fresh SDK revision if changed. Missing runtime or provider availability must be shown accurately. Do not mark a model downloaded, a job successful, or an artifact available without actual evidence.

## Interfaces and design precedents

The existing Portal is the human operation surface; the Console remains technical administration. Desktop navigation and phone drawer share the same account capability gates. Prefer short labels, a status column, a single primary action, and details on demand rather than repeated explanatory boxes. See [OCI Console navigation](https://docs.oracle.com/en-us/iaas/Content/GSG/Concepts/new-console.htm) and [Cloudscape design patterns](https://cloudscape.design/patterns/). Execution and retry design follows the underlying [Cloudflare idempotency principles](https://developers.cloudflare.com/workflows/build/rules-of-workflows/), [D1 atomic batches](https://developers.cloudflare.com/d1/sql-api/sql-statements/) and existing exact-revision contracts, without introducing a paid managed orchestration dependency.
