# KDNA MCP 0.12.0 — local stdio Read adapter

This local stdio MCP server (`@aikdna/kdna-mcp-server@0.12.0`) delegates native container `0.6.0` admission and scoped Read operations to the locally resolved CLI `0.50.0` / Core `0.39.3` / Read `0.16.0` graph (`kdna.read/0.7.0-candidate`); the runtime guard enforces same-major minimums CLI `0.50.0` / Core `0.39.3` / Read `0.16.0` and accepts newer same-major minor and patch upgrades gated on container `0.6.0` and `kdna.read/0.7.0-candidate`. `@aikdna/kdna-mcp-server@0.12.0` adds byte-identical `cache_stable: true` reads (plus optional `--cache-stable` startup default), opt-in mode-0600 symlink-refused JSONL receipt logging (`--receipt-out <abs-jsonl>`, `kdna.read.receipt/1.0.0`) and opt-in `--emit-meta-receipt` (never emitting `CallToolResult._meta` by default), single-call multi-asset batch `selections[]`, `wire_dedup: true` (`kdna.read.wire/2`), Chinese/Arabic `section` resolution with `KDNA_SECTION_EMPTY` guard, `max_brake_hops`, unified `composeMultiAssetCatalog` on `kdna.catalog_all`, and `has_calibration` catalog hint propagation — while keeping the `4` core tools in `tools/list` under `3,200` UTF-8 bytes and preserving full backward-compatible `tools/call` dispatch for all legacy tool names, zero-plaintext-on-disk password sources, MCP `2026-07-28` (`2025-*` / `2024-11-05` compat, stateless `_meta`, `server/discover`), read-only MCP `resources`, and `kdna.reload`. Historical MCP `0.5.0`–`0.5.1` and CLI `0.36.x` workspace flows are superseded by this operator-bound native `0.6.0` adapter.

## Operator-controlled startup

```sh
node /absolute/installed/mcp-server/bin/kdna-mcp.mjs --help
node /absolute/installed/mcp-server/bin/kdna-mcp.mjs --version
node /absolute/installed/mcp-server/bin/kdna-mcp.mjs --asset /absolute/selected.kdna --allow-read
# Optional multi-asset explicit operator allowlist (repeatable --asset, max 16, zero directory scanning):
node /absolute/installed/mcp-server/bin/kdna-mcp.mjs --asset /absolute/first.kdna --asset /absolute/second.kdna --allow-read
# Optional for single password-protected 0.6.0 .kdna files (keychain, direct command, mode 0600 file, or fd >= 3; zero temp password files):
node /absolute/installed/mcp-server/bin/kdna-mcp.mjs --asset /absolute/selected.kdna --allow-read --password-keychain kdna:my-asset
node /absolute/installed/mcp-server/bin/kdna-mcp.mjs --asset /absolute/selected.kdna --allow-read --password-cmd 'op read "op://Vault/KDNA/password"'
node /absolute/installed/mcp-server/bin/kdna-mcp.mjs --asset /absolute/selected.kdna --allow-read --password-file /absolute/passphrase.txt
# Mix protected and public files, with a passphrase source scoped to one file:
node /absolute/installed/mcp-server/bin/kdna-mcp.mjs --asset /absolute/protected.kdna --asset-password-keychain kdna:my-asset --asset /absolute/public.kdna --allow-read
node /absolute/installed/mcp-server/bin/kdna-mcp.mjs --asset /absolute/protected.kdna --asset-password-file /absolute/passphrase.txt --asset /absolute/public.kdna --allow-read
# Optional: allow kdna.propose to write validated .proposal.json files into an explicit operator directory:
node /absolute/installed/mcp-server/bin/kdna-mcp.mjs --asset /absolute/selected.kdna --allow-read --proposal-out-dir /absolute/proposals
# Optional: out-of-band mode-0600 JSONL audit receipts, opt-in _meta.kdna_receipt, and default cache-stable prefix mode:
node /absolute/installed/mcp-server/bin/kdna-mcp.mjs --asset /absolute/selected.kdna --allow-read --cache-stable --receipt-out /absolute/read-receipts.jsonl
node /absolute/installed/mcp-server/bin/kdna-mcp.mjs --asset /absolute/selected.kdna --allow-read --emit-meta-receipt
```

The **OS process argv**, supplied by an actual local operator or trusted
launcher, is the sole input-selection/read-permission channel, including
passphrase sources for password-protected files. It is outside
model-controlled MCP stdin. The Host must not let model tool parameters,
initialize fields, instructions in an asset or edits to startup configuration
establish or widen this binding. A Host that lets a model launch arbitrary
commands has not established that trust boundary merely by running this server.

The operator must have selected each file for the intended task and recipient.
Existing complete authorization needs no repeated internal approval. Missing
substantive choices are resolved by the Host before startup. The server cannot
attest human identity, local-only model processing or another Host's entitlement.

Each operator-supplied `--asset` path (1 to 16 explicit absolute
non-traversal `.kdna` files, up to 16 MiB each; zero directory scanning) is
safely resolved via `fs.realpathSync` (supporting macOS `/var/folders` aliases,
POSIX symlinks, Windows Junctions, and drive-letter normalization), verified to
target a regular `.kdna` file, opened read-only with `O_NOFOLLOW` and `dev`/`ino`
identity checks, and copied byte-for-byte into a mode-0700 private temporary
directory with a mode-0600 file. No ZIP or payload is parsed by this adapter.
Official CLI/Core/Read admit each private copy in its own isolated session. When an
original bound `--asset` file is atomically replaced on disk (e.g., via
`kdna activate`), the adapter tracks `(dev, ino, mtimeMs, size)` on the
operator-bound path (zero directory scanning), verifies the staged replacement
via `realpathSync` + `O_NOFOLLOW` + CLI `inspect` admission (rejecting corrupt
replacements while preserving the active snapshot), atomically rotates to a new
`0o600` snapshot copy, increments `generation`, invalidates prior-generation
handles and audits, and emits `notifications/resources/updated` and
`notifications/resources/list_changed`. Temporary copies are removed on normal EOF/cancel/signal shutdown; uncatchable
termination can leave private local copies and needs operator cleanup. TMPDIR
chooses storage, not authority. Use a private directory controlled by the operator.

No startup arguments, or --asset without --allow-read, leaves the server
unbound; no selected path is opened. --allow-read without --asset is an
argument error. Model tools cannot bind, reopen or choose a path. Legacy
workspace/consent/password environment values do not grant permission.

## Runtime model and expectations

One server process serves one fixed, operator-bound asset allowlist for its whole lifetime.

- **Fixed launch-time allowlist (1 to 16 `--asset` files).** A launch binds the
  explicit operator allowlist (one `--asset` file or up to 16 repeated `--asset`
  flags, with zero directory scanning) together with the `--allow-read`
  permission; `kdna.cancel` or process exit closes every bound session and
  revokes the entire process binding, and only a new operator-controlled launch
  can select again. No tool call can bind, widen, reopen or switch paths
  mid-process.
- **`--allow-read` is the only read permission.** Without the operator-supplied
  flag the server stays unbound; no tool parameter, asset instruction or
  configuration edit establishes or widens it (see "Operator-controlled
  startup").
- **Reads are safely queued per bound asset session.** Overlapping or parallel
  tool calls from multi-agent Hosts (e.g., `kdna.overview`, `kdna.catalog`,
  `kdna.inspect`, and `kdna.read` dispatched concurrently) are serialized safely
  through each bound asset's FIFO session queue with per-request isolation and
  error boundaries instead of failing spuriously. `kdna.cancel` or a matching
  `notifications/cancelled` aborts queued and in-flight reads cleanly and closes
  the process binding.
- **Every read call enforces a byte budget (with optional safety-first degradation).**
  `kdna.overview`, `kdna.overview_all`, `kdna.catalog`, and `kdna.catalog_all`
  accept an optional integer `budget_bytes` (0 through 1000000, defaulting to
  `1000000`); `kdna.read`, `kdna.expand`, and `kdna.audit` each require an
  explicit integer `budget_bytes` (0 through 1000000). On `kdna.overview`,
  `kdna.overview_all`, and default `presentation: "body"` reads (`catalog`,
  `catalog_all`, `read`, `expand`), callers may pass
  `budget_strategy: "degrade"` (default `"strict"`): `degrade` delegates to
  `@aikdna/kdna-read/compact-view` RFC-0005 safety-first degradation, dropping
  lower-priority auxiliary prose while preserving Tier-0 safety constraints
  (boundaries, misuse, active exceptions, mandatory conflict/qualify closure)
  and failing closed with `READ_BUDGET_INSUFFICIENT` (`floor_bytes`) if
  `budget_bytes` falls below the Tier-0 safety floor. `budget_strategy: "degrade"`
  is rejected on `presentation: "full"` and `"task"`.

## MCP transport and tools

Use newline-delimited JSON-RPC 2.0 over local stdio. Initialize with the client's
supported `protocolVersion` string, a `capabilities` object and `clientInfo`
containing string `name` and `version` fields. The adapter supports MCP protocol
versions `2026-07-28`, `2025-11-25`, `2025-06-18`, `2025-03-26`, and `2024-11-05`:
when a client sends a supported version, `initialize` echoes that exact version;
when a client sends an unknown or newer version, `initialize` negotiates `2026-07-28`.
The server advertises `tools: {}` and `resources: { subscribe: true, listChanged: true }`.
Legacy clients complete `initialize` and `notifications/initialized` before calling
tools or reading resources; `2026-07-28` clients may also call `server/discover`
statelessly or invoke `tools/list`, `tools/call`, `resources/list`, and `resources/read`
directly with `_meta: { protocolVersion: "2026-07-28" }`. Neither initialization nor
stateless discovery ever grants file or action permission. Malformed initialization
and legacy tool requests before readiness remain errors.

Request `params` may contain an optional `_meta` object. Its `progressToken`,
when present, must be a string or finite number (`0` is valid), and `protocolVersion`,
when present, must be a non-empty string. The adapter accepts this transport metadata
without emitting progress notifications and ignores other opaque metadata. Metadata
is never forwarded into tool arguments, operator startup binding or public Read input.
This adds no permitted tool argument or method parameter beyond request-level `_meta`.

### Default `tools/list` Surface (4 Core Tools, compact schema)

| Core Tool | Arguments | Result |
| --- | --- | --- |
| `kdna.catalog` | optional `asset_id`, optional `artifact_digest`, optional `view` (`"catalog"` \| `"overview"`, default `"catalog"`), optional `cache_stable` (boolean; byte-identical output with zero per-session handles), optional `budget_bytes` (default 1000000), optional `budget_strategy`, optional `presentation` (`"compact"` default \| `"body"` \| `"full"` \| `"raw"` \| `"task"`), optional `view_budget_bytes` | Lists catalog (compact by default with routing cues `when`, `section`, sparse brake flags including `has_calibration`, and `catalog_routing_summary`) or overview of bound asset(s): omitting `asset_id` on a 1-asset binding returns that asset; omitting `asset_id` on a >1-asset binding returns all explicitly operator-bound assets (`catalog_all` via `composeMultiAssetCatalog` or `overview_all`, zero directory scanning) |
| `kdna.read` | `judgment_ids` (1..64 unique IDs; auto-defaults `asset_id`, `asset_version`, and `budget_bytes` on a 1-asset binding), `judgment_id`, `section` (exact `id`/`number`/`title`, Chinese `"一".."二十"` ↔ Arabic `1..20`, ordinal fallback, `KDNA_SECTION_EMPTY` guard), `selections` (1..16 multi-asset batch entries `{ asset_id?, asset_version?, artifact_digest?, judgment_ids? \| section? }`), bounded `all: true` (single-turn read strictly capped at `<= 25` judgments AND `<= 32,768` UTF-8 bytes; fails closed with `KDNA_READ_ALL_TOO_LARGE` when exceeded), `expand_handle`, OR legacy `selection`; optional `asset_id`, `asset_version`, `artifact_digest`, `wire_dedup` (`kdna.read.wire/2`), `cache_stable`, `max_brake_hops` (`>= 1`), `catalog_digest`, `budget_bytes` (default 1000000), `budget_strategy`, `presentation` (`"compact"` default \| `"body"` \| `"full"` \| `"raw"` \| `"task"`), `view_budget_bytes` | Exact selection, section read, multi-asset batch selection (`kdna.read.multi-selection/1`), or bounded `all: true` with mandatory closure in compact (`kdna.read.compact/1.2.0`) or `wire_dedup` (`kdna.read.wire/2`) view, or target-scoped expansion of an issued handle through the owning CLI session |
| `kdna.diff` | `base_asset_id` / `target_asset_id` (or `base_artifact_digest` / `target_artifact_digest`, `base_slot_index` / `target_slot_index`; omitted on 2-asset binding compares slot 0 vs 1), optional `format` (`"json"` / `"human"`), optional `verbose` | Read-only structural comparison (`kdna.diff/1` or human diff) of two operator-bound assets via official CLI `diff` |
| `kdna.propose` | `proposals` or `attribution` (plus optional `asset_id`, `artifact_digest`, `target_version`, `summary`, `rationale`, `trace_id`; `auto_apply_allowed` locked to `false`) | Builds and validates a non-destructive `kdna.proposal/1.0.0` artifact (`human_only`, never modifies `.kdna`). Writes `.proposal.json` only if `--proposal-out-dir` was set at startup; otherwise returns `written_path: null` |

### Backward-Compatible Legacy `tools/call` Aliases (Hidden from Default `tools/list`)

All prior tool names remain transparently callable via `tools/call` so existing callers never break:

| Legacy Tool | Arguments | Result |
| --- | --- | --- |
| `kdna.binding-status` / `kdna.binding_status` | {} | Local binding state (including `bound_asset_count`, `bound_assets`, `body_view_contract`, `compact_view_contract`, and `overview_view_contract`), not a public authority receipt |
| `kdna.inspect` | optional `asset_id`, optional `artifact_digest` | Official CLI technical admission/metadata (all bound assets when omitted in multi-asset mode) |
| `kdna.overview` | optional `asset_id`, optional `artifact_digest`, optional `budget_bytes` (default 1000000), optional `budget_strategy` (`"strict"` or `"degrade"`) | Single-call bounded whole-asset overview (`kdna.read.overview/1.0.0`) |
| `kdna.overview_all` | optional `budget_bytes` (default 1000000), optional `budget_strategy` (`"strict"` or `"degrade"`) | Aggregated whole-asset overviews (`kdna.read.overview/1.0.0`) across all operator-bound assets in one call |
| `kdna.catalog_all` | optional `budget_bytes` (default 1000000), optional `budget_strategy`; optional `presentation` | Aggregated public catalogs across all operator-bound assets in one call (fail-closed if any bound asset fails admission or exceeds budget) |
| `kdna.expand` | exactly one of `handle`, `handle_ref`, `handle_id`, or `expand_target` (`"<kind>:<id>"`), optional `asset_id`, optional `artifact_digest`, `budget_bytes`, optional `budget_strategy`; optional `presentation` | Expands an issued handle, task `handle_ref`, session `handle_id`, or direct `expand_target` in the owning CLI session (fails closed with `MCP_ARTIFACT_DIGEST_MISMATCH` if `artifact_digest` disagrees) |
| `kdna.audit` | `audit_ref`, `budget_bytes` | Exact original full result of an earlier task delivery |
| `kdna.reload` | {} | Checks bound `--asset` file stats (`dev`, `ino`, `mtimeMs`, `size`; zero directory scanning), rotates any valid `kdna activate` update, bumps `generation`, invalidates prior handles, and emits resource notifications |
| `kdna.cancel` | {} | Closes every bound asset's session and revokes the entire process binding |

### Read-Only MCP Resources & Hot-Refresh

Every operator-bound `--asset` is also exposed as read-only JSON MCP resources via `resources/list`, `resources/read`, `resources/subscribe`, and `resources/unsubscribe`:

- `kdna://asset/<asset_id>/overview` (and `kdna://slot/<slot_index>/overview` when bound files share an `asset_id` or before identity admission)
- `kdna://asset/<asset_id>/catalog` (and `kdna://slot/<slot_index>/catalog`)

When an operator-bound file is replaced atomically on disk (for example via `kdna activate`), both the background stat watcher and pre-call/`kdna.reload` checks stage and admit the replacement, bump `generation`, clear prior-generation handles/audits (`MCP_REFERENCE_UNAVAILABLE` / `READ_HANDLE_STALE`), and emit `notifications/resources/updated` (for subscribed URIs) plus `notifications/resources/list_changed`.

For catalog/read/expand, `presentation` is `"compact"`, `"body"`, `"full"`, `"raw"`, or `"task"`.
Omission defaults to `"compact"` (`kdna.read.compact/1.2.0`) on `kdna.read`, `kdna.catalog`, `kdna.catalog_all`, and `resources/read .../catalog` (emitting routing cues `when`, `section`, sparse brake flags, and `catalog_routing_summary` on catalogs), and `"body"` on full-handle `kdna.expand`, whenever the installed Read package provides those projections (the fixed combination below always does); on an installation without them, omission keeps `"full"` and explicit `"compact"`/`"body"` requests are refused with `MCP_MODEL_VIEW_UNAVAILABLE`. `"raw"` is an explicit alias of `"full"` returning the complete uncompacted official envelope. Task presentation requires `view_budget_bytes`; other presentations reject that additional field.
These presentation options are not accepted by binding-status, inspect, audit,
or cancel, and `kdna.audit` always returns the exact full result it stored.

`kdna.binding-status` reports `presentation_default`, `catalog_presentation_default`, `read_presentation_default`, `body_view_contract`,
`compact_view_contract`, and `overview_view_contract` so a consumer can detect
the installed projections instead of assuming them.

Migration note for earlier consumers: a read that used to receive the official
envelope now receives the projected body by default. Pass
`presentation: "full"` to keep the previous answer, and request `"body"`
explicitly only when the body view is what the task needs.

Selection is the exact asset_id, asset_version and either one `judgment_id` or a `judgment_ids` array (1..64 unique ids) taken from the catalog. Exactly one of the two keys must be *present*, and the present key's value must also be valid: `judgment_id: null` beside a valid `judgment_ids` is refused, not ignored, and the declared JSON schema (`oneOf`, not `anyOf`) refuses the same inputs the adapter does, so a caller that skips schema validation gets the same refusals. The adapter maps both forms to the native `judgment_ids: [...]` selection, so one call can carry the whole set instead of repeating the full audit envelope once per judgment; `judgment_ids` is additive, the single-id form is unchanged, sending both at once is refused, and the 64-item bound is a tool-surface convenience limit rather than a KDNA limit. Expansion passes the complete handle unchanged and uses its `anchor.selection`; it does not fabricate or translate a handle.

After catalog, batch the judgments actually required for the task in one exact
selection. Keep the complete successful disclosure and use it for that task;
do not fetch the same selection from the same snapshot again without a reason.
Request another selection or an issued expansion only for a real information
need. A refusal, insufficient budget or deferred item is not content already
read. No repeat-avoidance rule grants new permission or permits reading a Host
cache, private file or raw payload to bypass the supplied result.

Budget is an integer from 0 through 1000000 bytes. Request lines are bounded to
1 MiB. Tools accept only their listed keys, never path/cwd/approved/allow_read.
Overlapping tool calls queue safely per bound asset session with per-request
error isolation. JSON/argument errors use JSON-RPC errors. Local
binding/process errors use an MCP_* tool error. Body presentation returns the
official Read projection of the complete result — authored content plus one
fingerprint whose `omitted`/`recovery` names what the full view restores, with
the non-selected closure members reduced behind their issued handles — as
JSON text in `content[0].text`. Full presentation returns the unchanged
official result in the same single text field. Task presentation uses the
adapter contract below in the same text field. No structuredContent or resource
field carries a second copy of the full result; the model-visible text is the
only channel and it is measurably smaller than the full result it was projected
from. Native `catalog_only` is a successful catalog result; rejected and no-body
results have `isError:true` (a rejection or no-body control is returned
verbatim rather than projected).

## Optional task presentation and exact audit

The task contract is `kdna.mcp.task-presentation/0.1.0`, a local adapter
representation rather than a new Core/Read envelope. For example, add
`presentation: "task"` and `view_budget_bytes: 1000000` to the catalog/read/expand
arguments your task already needs. `budget_bytes` still applies to the full
official Read. The independent `view_budget_bytes` bounds the complete encoded
task view. Both are integers from 0 through 1000000; a smaller presentation
does not bypass an official Read budget or permission decision.

Read all supplied content, canonical closure nodes, roles, method
interpretations, states, diagnostics, omissions and assessment. The view keeps
asset/version, tuple, snapshot and digests. It removes only supported exact
structural duplicates through an external `content_aliases` array. Each entry
has `at`, `from`, `node_id` and `role`: the JSON pointers are relative to
`content`; a null at `at` stands for the complete object at `from`. Resolve
alias dependencies before using the content. A null with no alias remains an
original null. The adapter injects no `$ref` into authored JSON, summarizes no
author prose and does not make unread/deferred bodies into completed reads.
Necessary author content can be reconstructed from the task view itself;
audit is not required to recover omitted conditions, exceptions or sources.

The inline `verification_summary` is also required reading. It retains signature
status (including absent versus verified) and the complete signature policy,
checksum status, origin kind, verification mode/semantic status, each digest's
status and profile, the signature-policy check's basis/policy/result and
`new_signature_verification`, and the original new-verification and I/O flags.
Do not treat an absent signature, reused prior verification or unevaluated
state as a new successful check. Only long capture/section proof material and
the full receipt require audit retrieval. Unknown verification fields make the
task representation unavailable rather than being silently discarded.

Issued expansion handles become `handle_ref` values with their target, anchor,
scope and expiry. An index entry without a corresponding issued reference
says `no_reference_in_this_delivery`; this is not evidence that its body was
read. Use either the old complete `handle` or the returned `handle_ref` in
`kdna.expand`, never both. The adapter resolves a reference to the original
handle; the official Read still validates the expansion.

`audit.audit_ref` identifies the exact full result originally used to produce
that task delivery. `kdna.audit` takes only that reference and `budget_bytes`.
It returns the original result, including its original verification, receipt
and long handles. It performs no new file read, verification or authorization;
an old receipt is not a fresh grant. Audit returns JSON text only. Do not
request it automatically after every task view, or the full material will be
supplied to the model again without a task need.

References are local to this live operator binding and the same snapshot,
asset/version, tuple and Host epoch. Their monotonic lifetime is at most 60
seconds; a short handle expires no later than its original issued handle.
Cancel, process/session termination or an observed scope change invalidates
them. The store holds at most 32 audits, 256 handles and 4 MiB of combined
encoded stored results/handles. These are engineering capacity limits, not
claims about model tokens, memory overhead, fees or answer quality.

If a complete view or audit exceeds its budget, it is refused with
`MCP_TASK_VIEW_BUDGET_EXCEEDED` or `MCP_AUDIT_BUDGET_EXCEEDED`; no partial body or
automatic full fallback is sent. An unsupported official shape returns
`MCP_TASK_VIEW_UNAVAILABLE`, not a fabricated rejection. Expired or foreign
references return `MCP_REFERENCE_UNAVAILABLE`; capacity exhaustion returns
`MCP_REFERENCE_STORAGE_FULL`. Keep these adapter failures separate from an
actual official rejection. A supported refusal keeps its full original causal
result, `status: rejected` and `audit: null` in the task representation. Change
the budget, explicitly choose full, or start a new authorized session only
when the task and permission permit it.

The pinned `kdna.section-bytes-node/0.1.1-candidate` admission refusal is also
supported. Its reason, stage, diagnostic and complete input observation remain
in `official_result`, including a null snapshot. It has no author body and
issues no audit or expansion reference. Unknown contract definitions or
additional fields require an explicit full presentation; they are not guessed.

The earlier Codex CLI 0.154.0 case remains a full-presentation observation. A
separate task-presentation model turn batched three judgments in one ready read
and used them while retaining uncertainty, scope and signature-policy limits.
It made no repeated selection read, audit or expand call. Named-model audit use
and expansion remain not yet evaluated in a named Host session; engineering tests do not establish them. A
separate deliberately truncated Host display led to cancellation and stopping,
not successful continuation. These cases do not certify other Hosts or routes.
See the [Codex observations](https://github.com/aikdna/kdna-skills/blob/main/integrations/codex/README.md#observed-task-presentation-case)
and [support matrix](https://github.com/aikdna/kdna-skills/blob/main/docs/agent-support-matrix.json).

Read uses one real locally resolved CLI child process in `--session --allow-read`
mode per bound asset (isolated by `asset_id` in multi-asset allowlist mode). The
adapter builds the public request tuple from the CLI's fixed binding; it does
not create a public snapshot, IR, identity or permission provider. Catalog,
successive selections and handles for a bound asset therefore share that
official process's snapshot. Keep the first complete catalog for later selections.
Inspection uses a separate real CLI inspect child and does not assert read,
writer, confirmation or action states from technical validity.

Each read has a 30-second local timeout, CLI output is bounded to 25 MiB and
stderr to 64 KiB. Cancellation, a matching notifications/cancelled requestId,
closed output or a failed session terminates the affected child; normal EOF
waits for already accepted work and closes stdin. Termination has a bounded
SIGKILL fallback for that owned child. Cancel revokes the entire binding;
reselection requires a new operator-controlled launch. Already delivered text
cannot be retracted, and cancellation is not an OS file-access trace.

The adapter opens no network endpoint and sends no network request. Stdio
delivery does not prove how another Host later processes the returned text.
Untrusted asset text never becomes a tool or shell command. Action execution,
discovery, asset-store scanning, workspace attachment mutation, decryption and
legacy load/plan-load/Runtime Capsule adaptation are absent.

## Match the asset's reader

This adapter reads native container `0.6.0` `.kdna` assets with `kdna.read/0.7.0-candidate`.
Public `0.6.0` assets require one or more explicit `--asset /absolute/selected.kdna`
flags (up to 16) with `--allow-read`. For each password-protected `0.6.0` asset
(`kdna.envelope.aead`, `password` entitlement), place `--asset-password-keychain <service[:account]>`,
`--asset-password-cmd <cmd>` (`shell: false`), `--asset-password-file /absolute/passphrase`,
or `--asset-password-fd <n>` (`n >= 3`) (plus optional `--asset-slot-index <0-15>`) after its
`--asset` and before the next `--asset`. For a launch with one file,
`--password-keychain`, `--password-cmd`, `--password-file`, `--password-fd`, and `--password-slot-index`
are also supported (all mutually exclusive per file). Resolved passphrases remain strictly in zeroed
in-memory buffers and are delivered to local CLI child processes without writing plaintext password
copies to disk. The local CLI receives only the credential bound to the file it is opening. Source disclosure
and revision use the direct CLI (`source-open` / `source-pack`) on the
unencrypted plaintext source rather than MCP read tools. An unsupported
container format is not permission to convert it implicitly or read its raw payload.

## Install and test from source

For an Agent-led task, begin with the [getting-started guide](https://github.com/aikdna/kdna-skills/blob/main/docs/GETTING_STARTED.md).
The installer requires Node.js 22 or later, npm, `bash` and `tar`. Cross-platform/Windows installation from the repository root also provides `install.ps1` and `scripts/install-cross-platform.mjs` (tested via cross-platform simulation pending real Windows execution). The earlier
CLI 0.47.1 / Core 0.37.12 / Read 0.13.6 graph was exercised with Node.js 22.22.3
and npm 10.9.8. Earlier companion graphs' runtime checks do not verify this
one on additional Node versions. The CI matrix is a set of required checks,
not evidence that every run has already passed. From `mcp-server/`:

```sh
npm ci --offline --ignore-scripts --omit=optional --no-audit --no-fund
npm test
```

The lock and twelve checked-in archives define the entire required dependency
graph. The runtime check verifies their SHA-256, SRI, package identity and lock
edges. All twelve required packages are installed; nine optional native entries
remain in the lock and are omitted. Pure JavaScript operation requires no native
install hook, registry substitution or global CLI fallback.

`npm test` runs the direct CLI, source MCP, fresh packed MCP, naming, runtime and
release-policy checks. The nested publication test uses npm's dry-run mode and
must stop at the release gate. Its recursion guard skips only its own nested
copy; normal test invocation must not set `KDNA_MCP_NESTED_PUBLISH_TEST`.

## Install a packed local consumer

From a source checkout's `mcp-server/`, create a **new** sibling directory:

```sh
node scripts/create-local-consumer.mjs ../../kdna-mcp-consumer
cd ../../kdna-mcp-consumer
npm ci --offline --ignore-scripts --omit=optional --no-audit --no-fund
node node_modules/@aikdna/kdna-mcp-server/bin/kdna-mcp.mjs --asset /absolute/selected.kdna --allow-read
```

The script verifies the source runtime, packs the current MCP implementation and
writes a consumer manifest, lock, archive hashes and thirteen archives. It
refuses an existing destination. Each runtime archive is an exact root `file:`
dependency, with a matching root override. This lets npm resolve dependencies
before extracting the MCP package. The published MCP manifest declares `@aikdna/kdna-cli@0.50.0` as its sole direct dependency (without duplicated transitive pins or `overrides`), while `@aikdna/kdna-core`, `@aikdna/kdna-read`, and `@aikdna/kdna-cli` use 3-package exact-pin atomic lockstep releases until `1.0` ABI stabilization; this explicit companion graph supplies the same checked bytes for offline use without depending on package-relative archive lookup.

The MCP tar has ten regular members: bin modules, package metadata,
README, LICENSE, and NOTICE (offline `vendor/*.tgz` archives stay excluded from
the published npm tarball). Tests, source tooling and
package-lock.json are excluded. The companion consumer lock is generated from
the checked source graph. The packed-consumer test installs with an empty npm
cache, then runs the same real stdio boundary suite against the installed bin.

Canonical npm publication of `@aikdna/kdna-mcp-server` runs exclusively via the GitHub Release workflow after companion packages (`@aikdna/kdna-core`, `@aikdna/kdna-read`, `@aikdna/kdna-cli`) are published on the official registry. Source and installed process tests do not
establish named Host adoption, human review, authorship or Creation acceptance.

## Native section contract boundary

Until `1.0` ABI stabilization, `@aikdna/kdna-core`, `@aikdna/kdna-read`, and `@aikdna/kdna-cli` use **3-package exact-pin atomic lockstep releases**. At runtime, `@aikdna/kdna-mcp-server` resolves `@aikdna/kdna-core` and `@aikdna/kdna-read` strictly through `@aikdna/kdna-cli`'s own module graph (so isolated global co-installs work cleanly without `MCP_RUNTIME_INVALID`), loads `model-view` and `compact-view` from that same CLI-resolved Read directory, and maintains **same-major forward compatibility** (`cli >= 0.50.0`, `core >= 0.39.3`, `read >= 0.16.0`) without brittle single-commit `bindingBytes` SHA-256 lockstep while remaining fail-closed against real diamond Core splits between CLI and Read, version downgrades, major jumps, container/Read tuple drift (`0.6.0` / `kdna.read/0.7.0-candidate`), and untrusted symlink escapes. In this source checkout, the offline verification harness additionally pins the exact CLI `0.50.0` binding SHA-256 `c3049a534edc7eed0c1357eb7ac3c15f13d067d230bc98bc740c47ddab2bb3f2` and twelve vendored archives. The adapter delegates native admission and retained section reads to that runtime. Preserve catalog-only status, mandatory closure, native handle origin, diagnostics, absent declarations and explicit empty states. Technical validity, Read and static declarations do not establish live Creation authority, human confirmation or action permission.

The public regression corpus is generated from synthetic authored JSON with the fixed CLI. It tests real native containers and one deliberately truncated container; no legacy component-format asset is treated as current native input.
