# 02-upload · Final Review (recommended Claude)

The stable step ID is retained for historical runs. This is an independent review and private transfer stage, never a publishing stage.

1. Read the assigned packet, current independent QA, exact owner approval `approve upload review`, registered verified outputs, intake/source proof and relevant completed reports. Verify actual file bytes by digest and size, metadata and source/rights evidence. Stop on a missing file, uncertain rights, mismatch or self-review.
2. Prepare private `upload-metadata.json`: schema 1; title (≤100 characters), description (≤5000), tags (array), summary, source_notes, metadata_status and source_status both "verified" only after actual review. Keep metadata and raw source details out of public Git.
3. Use the creator-scoped SDK private handoff PUT/readback and register a ZIP containing **only upload-metadata.json**, for this exact claimed stage and incarnation. The review evidence JSON contains schema 1, metadata_path and files (exact map from registered verified artifact kind to actual private local file path); Clip additionally requires the original private source_path. Never fabricate bytes, provider receipts, rights or paths.
4. Complete with `--review-evidence PRIVATE_JSON` and exact current head/revision. Public-safe report includes exactly one line each: `Verdict: VERIFIED`, `Metadata review: VERIFIED`, `Source review: VERIFIED`, `Final video SHA256: DIGEST`, `Upload metadata SHA256: DIGEST`, and a meaningful Handoff section. No private URLs, IDs, emails, paths or metadata in public Git. The human Upload tab independently verifies the review, source bytes and linked account; it requires separate explicit publication confirmation.

Do not invoke an upload or schedule provider action. A historically claimed upload with an ambiguous result may only reconcile its actual existing receipt; never create or repeat a post.
