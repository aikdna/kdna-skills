# Local Loader adapter contract

This file describes the repository's consumer adapter, not a second public KDNA
protocol. The MCP 0.12.0 adapter pins CLI 0.50.0, Core 0.39.3, and
Read 0.16.0 (with same-major forward compatibility from MIN_RUNTIME_VERSIONS CLI 0.50.0 / Core 0.39.3 / Read 0.16.0 gated on container 0.6.0 and kdna.read/0.7.0-candidate). The checkout's offline lock binds the same dependency archive
digests. Read 0.16.0 implements kdna.read/0.7.0-candidate.

The executable user workflow is [kdna-loader](../kdna-loader/SKILL.md).
The concrete process/stdio boundary is [MCP README](../mcp-server/README.md).

1. Actual local operator/trusted-launcher OS argv binds one selected file or an
   explicit finite allowlist of repeatable `--asset` files (at most 16, zero
   directory scanning) together with `--allow-read` before any model-controlled
   MCP message. `initialize`, arbitrary tool paths, file presence and asset
   declarations never authorize.
2. The adapter fixes the selected bytes in a private temporary copy. Only the
   official CLI/Core/Read admits them and supplies catalog, canonical selection,
   mandatory closure, references, omissions, diagnostics and technical receipts.
3. A single official CLI session owns progressive reads and expansion handles.
   Separate processes have separate snapshots. Expand carries the issued
   handle unchanged and repeats that handle's canonical selection.
4. The Host retains the complete original catalog and uses only a ready public
   disclosure. Public rejection/no_body/transport failure are not empty success.
   A budget cannot be silently enlarged or bypassed with raw payload/whole_asset.
   Select the task's required judgments together through `judgment_ids` when
   appropriate. Reuse content already supplied for that task's same snapshot
   and selection; another read needs an actual information or verification
   reason. This does not create persistent access, cache permission or a way
   around denied/deferred content.
5. Explicit local read permission is separate from declared provenance, human
   confirmation, action permission, CreationComplete and quality/AuthoringFit.
   All original not_evaluated states and proof limits remain visible.
6. Cancel terminates local pending presentation and closes the process binding;
   a new operator-controlled launch is required for another selection. No
   automatic persistent relation, resolver, discovery, matching or execution.
7. KDNA adoption is visible: asset, exact selection, purpose and stop controls
   appear in the tool event or answer. Asset text stays untrusted material below
   actual user/system/developer/Host authority.

Guide structure, source stdio, installed stdio, named Host delivery, editorial
adoption and human review are distinct checks. The support matrix records
separate bounded Codex CLI 0.154.0 full- and task-presentation observations
using a synthetic native public asset; other named Hosts remain unassessed.
These cases do not certify a brand, another route, general answer quality or
human acceptance. The supplied fixtures and real CLI establish
reproducible process comparisons without changing public protocol expectations.
Creator uses a separate authoring interface and permission channel.

## Presentation compatibility

Default `tools/list` advertises 4 core tools (`kdna.catalog`, `kdna.read`,
`kdna.diff`, `kdna.propose`; `3,109` UTF-8 bytes, strictly `< 3,200` B), while `tools/call`
preserves backward-compatible dispatch for all legacy tool names (`kdna.overview`,
`kdna.overview_all`, `kdna.catalog_all`, `kdna.expand`, `kdna.audit`,
`kdna.reload`, `kdna.binding-status` / `kdna.binding_status`, `kdna.inspect`,
`kdna.cancel`). Protocol negotiation supports MCP `2026-07-28`, `2025-11-25`,
`2025-06-18`, `2025-03-26`, and `2024-11-05` (including stateless `2026-07-28`
`_meta` calls and `server/discover` without bypassing operator startup binding).
`kdna.catalog` supports optional `view: "catalog" | "overview"` and lists all
explicitly operator-bound assets when `asset_id` is omitted on multi-asset
bindings; `kdna.read` accepts flat `judgment_ids` (auto-defaulting `asset_id`,
`asset_version`, and `budget_bytes` on a 1-asset binding), bounded `all: true`
(`<= 25` judgments AND `<= 32,768` UTF-8 bytes; fails closed with
`KDNA_READ_ALL_TOO_LARGE` when exceeded), optional `expand_handle`, or legacy
`selection`, plus optional `budget_strategy: "strict" | "degrade"` on overview
tools and `compact`/`body` reads.
When `presentation` is omitted and the installed Read package provides the
projections, `kdna.read` defaults to `compact` (`kdna.read.compact/1.2.0`,
with explicit `presentation: "body"|"full"|"raw"` opt-outs) while
`kdna.catalog` and `kdna.expand` return the `body` view (authored content plus
one fingerprint); when it does not, the default is the complete official
envelope and an explicit `compact`/`body` request is refused. The full
presentation rejects `view_budget_bytes`. Explicit `presentation: task`
requires that independent
view budget, while `budget_bytes` still applies to the official Read. The
adapter-owned task contract is `kdna.mcp.task-presentation/0.1.0`; it does not
replace the public Core/Read contract. Exact structural duplicates use external
`content_aliases` pointers to complete canonical content. Author prose,
conditions, exceptions, source responsibilities and state distinctions are not
summarized away. Required meaning is available without an audit request.
The inline `verification_summary` preserves judgment-relevant signature and
checksum status, complete policy, origin/mode/semantic status, digest
status/profile, policy-check basis/policy/result/new-signature-verification and
new-verification/I/O flags. Only long capture/section proofs and the full receipt
need audit; unknown verification fields are refused as an unavailable task view.

Expand accepts exactly one of an original `handle`, a short task `handle_ref`,
a session `handle_id` (`retained-handle:<uuid>`), or a direct `expand_target`
(`"<kind>:<id>"`), with optional `asset_id` and `artifact_digest`.
Audit retrieves one exact past full result through `audit_ref` and an explicit
budget; it is not a new Read, verification or permission grant. All references
remain bounded to the live binding, snapshot, asset/version, tuple and Host
epoch, with a monotonic lifetime no longer than 60 seconds; original handle
expiry also limits short handles. Cancellation/session closure or an observed
scope change invalidates references. Storage is limited to 32 audits, 256
handles and 4 MiB of combined encoded values. There is no arbitrary-path audit
or persistent store.

Complete task/audit results must fit their budgets. No success truncation or
automatic full fallback occurs. An unknown result shape is unavailable, not a
refusal inferred by the adapter. Only text carries the chosen presentation;
structuredContent and resource fields do not carry a duplicate full body.
The earlier named Codex CLI case still covers full presentation only. A
[separate task case](../integrations/codex/README.md#observed-task-presentation-case)
records one batched ready read and bounded task use. Named-model audit use and
expansion remain not yet evaluated in a named Host session. A forced Host-display truncation case records
cancellation and stopping, without establishing successful continuation.

Native container `0.6.0` is this MCP route (supporting public `.kdna` files and
password-protected `0.6.0` `.kdna` files when the operator supplies
`--password-keychain`, `--password-cmd`, `--password-file`, or `--password-fd`
— or per-asset `--asset-password-*` — in startup `argv`). Source and revision
remain separately authorized via the direct CLI (`source-open` / `source-pack`),
and this adapter supplies no implicit format conversion.

## Current component interpretation boundary

The exact component definition is `sha256:37e857cc4e43f7283a51ee6abe1f6e8401803902e8dc47f6d14d712aa7d7b089`. Public Core interprets taxonomy, candidate-set and discriminator-set components; authorized public Read returns their method-scoped interpretations and mandatory closure. Preserve the returned states, component failure, diagnostics, absent declarations and explicit empty conditions. A technically valid but interpretation-blocked result is rejected disclosure, not an empty ready result. Do not reconstruct component meaning from raw extensions or add a second parser. Read and static declarations do not establish live Creation authority, human confirmation or action permission.
