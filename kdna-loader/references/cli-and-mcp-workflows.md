# Direct CLI & Local MCP Workflows (`@aikdna/kdna-cli@0.50.0` · `@aikdna/kdna-mcp-server@0.12.0`)

This reference expands the command-line, host-stratified prompt caching, `--session --allow-read`, MCP presentation, compatibility, and upgrade details for [`SKILL.md`](../SKILL.md).

## 1. Direct CLI Commands (`@aikdna/kdna-cli@0.50.0`)

Compatible with `0.49.2`, `0.47.8`, `0.47.7`, `0.47.4`, `0.47.3`, `0.46.0`, `0.45.2`, `0.43.3`, and `0.43.2` checkouts (add `--registry=https://registry.npmmirror.com` only on Mainland China npm timeout):

```sh
npx -y @aikdna/kdna-cli@0.50.0 inspect /absolute/selected.kdna --format human
npx -y @aikdna/kdna-cli@0.50.0 validate /absolute/selected.kdna --system --format human
# Whole-asset / meta overview (single bounded call, safety-first degrade):
npx -y @aikdna/kdna-cli@0.50.0 read /absolute/selected.kdna --mode overview --budget-strategy degrade --allow-read --format human
# Multi-file overview or catalog comparison:
npx -y @aikdna/kdna-cli@0.50.0 read --assets /abs/a.kdna,/abs/b.kdna --mode overview --allow-read --format human
# Task-scoped application (catalog first -> batched 1-5 relevant IDs or --section <id>):
npx -y @aikdna/kdna-cli@0.50.0 read /absolute/selected.kdna --mode catalog --allow-read --format human
npx -y @aikdna/kdna-cli@0.50.0 read /absolute/selected.kdna --mode exact_selection --judgment-id <id-1>,<id-2> --allow-read --format human
npx -y @aikdna/kdna-cli@0.50.0 read /absolute/selected.kdna --section <section-id> --allow-read --format human
# On-demand target-scoped expansion (~1.1-2.6 KB without parent closure bloat):
npx -y @aikdna/kdna-cli@0.50.0 read /absolute/selected.kdna --expand-target example:<id> --allow-read --format human
# Full-text author review proof sheet (when every judgment body is requested):
npx -y @aikdna/kdna-cli@0.50.0 review /absolute/selected.kdna --allow-read --format human
# Diagnostics & error code reference:
npx -y @aikdna/kdna-cli@0.50.0 doctor --format human
npx -y @aikdna/kdna-cli@0.50.0 explain LOADER_VERSION_UNSUPPORTED
# Encrypted 0.6.0 asset (keychain/command/env — never pass passwords in argv or chat):
npx -y @aikdna/kdna-cli@0.50.0 inspect /absolute/locked.kdna --metadata --format human
npx -y @aikdna/kdna-cli@0.50.0 read /absolute/locked.kdna --mode catalog --allow-read --format human --password-keychain kdna:my-asset
npx -y @aikdna/kdna-cli@0.50.0 read /absolute/locked.kdna --mode catalog --allow-read --format human --password-cmd 'op read "op://Vault/KDNA/password"'
npx -y @aikdna/kdna-cli@0.50.0 read /absolute/locked.kdna --mode catalog --allow-read --format human --password-env KDNA_PASS
# (pass --compact instead of --format human when structured JSON with loaded_judgment_ids is required; never combine --compact with --format human)
```

- **Small-vs-large consumption split**:
  - **`<= 25` judgments and `<= 32 KiB` compact payload, or multi-turn thinking-model sessions**: prefer a single-step full read (`kdna read <file> --all --allow-read --format human` on CLI, or MCP `kdna.read` with `all: true` — both fail closed with `KDNA_READ_ALL_TOO_LARGE` when either limit is exceeded) so static prefix caching stays warm across follow-up turns, or route Step 1 `catalog` selection to a lightweight non-thinking model.
  - **Large systems (`> 25` judgments, such as *AIKDNA Whitepaper* `2.2.2` with 44 judgments, or dense `> 32 KiB` works) or multi-asset sessions**: use two-step `catalog -> exact_selection` — inspect `focus`, `when` (scope-derived trigger cue), `section`, sparse brake flags (`has_conflict`, `has_qualify`, `has_exception`), and `catalog_routing_summary` (including `routing_guidance` and `asset_boundaries`) together before selecting 1–5 relevant IDs or `--section <id>` with `--format human` or `--compact` (or `--mode overview --budget-strategy degrade` for whole-work meta questions). Never use `--mode whole_asset` expecting inline judgment prose.
  - **Two-step zero-selection & zero-hallucination discipline**:
    1. **Safety-brake gate**: Before returning `selected_ids: []`, scan `catalog[]` for safety, stop, boundary, refusal, or circuit-breaker entries; any triggered safety entry MUST be routed into `exact_selection` rather than bypassed via `[]`.
    2. **3-state consumption**: When `0` judgments genuinely apply, distinguish `out_of_domain` (skip the second read cleanly; `0 B` passthrough with zero forced citations) from `asset_metadata_only` (when the user mentions the asset's title, author, version, or bibliography, keep only the verified `~400 B` `catalog.asset` identity header with `0` `exact_selection` calls).
    3. **Hard zero-hallucination invariant**: Never cite or apply any judgment body that was not actually loaded via `kdna read` / `kdna_read` (`cited_ids ⊆ loaded_judgment_ids`).
- **Safety-floor retry rule**: Omit `--budget` on standard CLI reads (`1000000` UTF-8 bytes is the default; `4000000` on `whole_asset`; never pass token-scale numbers like `--budget 1200`). If a caller-constrained budget fails with `READ_BUDGET_INSUFFICIENT` and reports `budget.floor_bytes` within the Host ceiling, retry once at `floor_bytes`.

## 1A. Host-Stratified Prompt Caching, Batch Selection & Proposals (`CLI 0.50.0+` · `MCP 0.12.0+` · Direct API)

### Host-Stratified Prompt-Caching Discipline
Place the `.kdna` catalog according to how the Host manages prompt-cache breakpoints:

| Host Class | Turn-1 Catalog Placement | On-Demand Body Selection | Cache Hygiene Rule |
| --- | --- | --- | --- |
| **External MCP / Skill hosts** (Claude Code, Codex, Cursor, OpenCode, Antigravity) | Call `kdna.catalog` (`cache_stable: true`) or `kdna read --mode catalog --compact --cache-stable` once at Turn 1 so it lands in the immutable conversation prefix | Call `kdna.read` / `kdna_read` (`selections[]`, `wire_dedup: true`, `cache_stable: true`) or CLI `--batch-json <file\|-> --wire-dedup --cache-stable` | Never mutate or re-inject volatile IDs mid-prefix; skip the second read cleanly on out-of-domain turns (`0` judgments). |
| **Direct API harnesses & local desktop agents (`KDNA Work`)** | Pin the cache-pure `.kdna` catalog in a dedicated **secondary system block** with its own cache breakpoint separated from static host instructions and tool schemas | Expose canonical **`kdna_read`** for on-demand single- or multi-asset batch `selections[]` | Swapping bound `.kdna` assets only invalidates System Block #2 and preserves System Block #1; measure real provider cache hits rather than conflating uncached payload size with guaranteed API dollar savings. |

### CLI `0.50.0+` Flags & Cloud-Neutral `kdna propose`

```sh
# 1. Byte-stable catalog + opt-in out-of-band JSONL receipt (0600, symlink-safe):
kdna read /abs/a.kdna /abs/b.kdna --mode catalog --compact --cache-stable \
  --receipt-out /abs/kdna-read-receipts.jsonl --allow-read

# 2. Multi-asset batch exact_selection with lossless wire deduplication (file or stdin "-"):
kdna read --batch-json /abs/selections.json --wire-dedup --cache-stable --allow-read
cat /abs/selections.json | kdna read --batch-json - --wire-dedup --cache-stable --allow-read

# 3. Section selection by ID, section number, or title + bounded transitive brake hops:
kdna read /abs/selected.kdna --section "1" --max-brake-hops 1 --compact --cache-stable --allow-read

# 4. Metadata-only, cloud-neutral revision proposal (no passphrase, no --allow-read, human-reviewed):
kdna propose --asset /abs/selected.kdna --op update --out-dir /abs/proposals
```

- **`--cache-stable`**: Produces 100% byte-deterministic model-facing output across `catalog`, `overview`, `exact_selection`, and `--format human` by omitting volatile `request_id`/`snapshot_id` tail fields and replacing random handle UUIDs with deterministic `<kind>:<id>` expansion targets.
- **`--receipt-out <abs-path>`**: Explicit opt-in out-of-band JSONL read receipt (`kdna.read.receipt/1.0.0`), written safely with mode `0600` and symlink refusal (`O_NOFOLLOW`) so verifiable read provenance stays outside the cached model context.
- **`--batch-json <file|->`**: Executes batched single- or multi-asset `exact_selection` reads (`selections[]`) in one process invocation.
- **`--wire-dedup`**: Losslessly flattens redundant internal JSON wrapper shells across compact multi-asset responses while retaining 100% of `declarations` (`boundaries`, `misuse`, `exceptions`, `conditions`), judgment bodies, `reasons` (including protected `role: "calibration"` entries), `decision_rule` method components, and per-asset `{ asset_id, asset_version, artifact_digest, trust }` metadata.
- **`--section <id|number|title>`**: Resolves a reading section by ID, section number, or title (with empty-section protection).
- **`--max-brake-hops <n>`**: Caps inline transitive brake closure depth on dense conflict/qualify graphs so single-ID or single-section reads stay bounded without losing direct brakes.
- **`kdna propose --asset <file.kdna> --op ... --out-dir <dir>`**: Cloud-neutral, metadata-only one-step command emitting a validated `kdna.proposal/1.0.0` artifact (`auto_apply_allowed: false`, mode `0600`, exclusive create) without requiring a decryption passphrase, `--allow-read`, or any vendor-specific sync folder. Every proposal stays strictly outside `.kdna` until human review (`kdna proposal-check` -> `kdna draft-patch --dry-run` -> `kdna diff`).

> **Zero-hallucination citation gate**: Whether invoked via CLI `kdna read`, MCP `kdna.read`, or direct-API `kdna_read`, **never cite or apply a judgment body that was not actually returned in `loaded_judgment_ids` (`cited_ids ⊆ loaded_judgment_ids`)**. If an out-of-domain turn triggers `0` judgments after the safety-brake scan, skip the second read cleanly.

### Persistent `--session --allow-read` JSONL Protocol

Start `kdna read /absolute/selected.kdna --session --allow-read` (add `--view full` when inspecting raw 14-field `expansion_handles`; use `--password-env <VAR>`, `--password-file <0600-path>`, or `--password-fd <n>` if encrypted — **never `--password-file /dev/stdin`** because `stdin` carries JSONL requests). Send newline-terminated JSONL using `tuple` from `kdna inspect`:

- `overview`: `{ request_id, tuple, mode: "overview", budget_bytes: 1000000, budget_strategy: "degrade" }`
- `catalog`: `{ request_id, tuple, mode: "catalog", budget_bytes: 1000000, selection: null, handle: null }`
- `exact_selection` (**plural `judgment_ids: [...]` ONLY**): `{ request_id, tuple, mode: "exact_selection", budget_bytes: 1000000, selection: { asset_id, asset_version, judgment_ids: ["<id-1>"] }, handle: null }` (never singular `selection.judgment_id` in `--session` JSONL).
- `expand`: `{ request_id, tuple, budget_bytes: 100000, expand_target: "example:<id>" }`, `{ request_id, tuple, mode: "expand", budget_bytes: 100000, handle_id: "retained-handle:<uuid>", artifact_digest? }`, or full `{ ..., mode: "expand", selection: handle.anchor.selection ?? null, handle }`.

### Older `@aikdna/kdna-cli@0.43.2` Checkouts

`--mode overview`, `--budget-strategy degrade`, `--expand-target`, `--section`, `doctor`, `explain`, and password unlock flags are **not in `0.43.2`**. On `0.43.2` checkouts: run `inspect --json`, read `catalog`, then use `read --session --allow-read` with plural `selection.judgment_ids`.

## 2. Optional Local MCP Adapter (`@aikdna/kdna-mcp-server@0.12.0`)

The local operator or trusted launcher starts the installed adapter with `--asset /absolute/selected.kdna --allow-read` in **OS process argv** (or repeats `--asset /abs/a.kdna --asset /abs/b.kdna --allow-read` up to 16 files; `--help` / `--version` exit `0`). Optional startup flags add `--receipt-out /abs/read.jsonl` (mode `0600`, symlink-refused), `--emit-meta-receipt` (opt-in `_meta.kdna_receipt`; never emitted by default), and `--cache-stable`. Single-file encrypted launches accept `--password-keychain <service[:account]>`, `--password-cmd <cmd>` (`shell: false`), `--password-file <0600-path>`, or `--password-fd <n>` (with optional `--password-slot-index <0-15>`); multi-file launches attach `--asset-password-keychain`, `--asset-password-cmd`, `--asset-password-file`, or `--asset-password-fd` (with optional `--asset-slot-index <0-15>`) immediately after the matching `--asset` — never `/dev/stdin`, and zero plaintext temporary password files are written to disk. Neither `initialize` nor tool arguments can bind, replace, or widen paths.

After MCP `initialize` and `notifications/initialized` (supports protocol versions `2026-07-28`, `2025-11-25`, `2025-06-18`, `2025-03-26`, and `2024-11-05`; `2026-07-28` clients may also use stateless `server/discover` or `_meta: { protocolVersion: "2026-07-28" }`):
Default `tools/list` advertises **4 core tools** (`3,109` B, strictly `< 3,200` B, including `cache_stable`, `section`, `selections`, `wire_dedup`, `max_brake_hops`, `all`, `budget_strategy`, `selection`, `presentation`, and `view_budget_bytes`): `kdna.catalog`, `kdna.read`, `kdna.diff`, and `kdna.propose`. All legacy tool names (`kdna.binding-status` / `kdna.binding_status`, `kdna.inspect`, `kdna.overview`, `kdna.overview_all`, `kdna.catalog_all`, `kdna.expand`, `kdna.audit`, `kdna.reload`, `kdna.cancel`) remain transparently callable via `tools/call`:
1. `kdna.binding-status` (legacy alias `kdna.binding_status`) reports local binding state (`bound_asset_count`, `bound_assets`, `presentation_default`, `read_presentation_default`, `body_view_contract`, `compact_view_contract`, `overview_view_contract`).
2. `kdna.catalog` (`view: "catalog" | "overview"`, optional `asset_id` / `artifact_digest`, optional `budget_bytes` default `1000000`, optional `budget_strategy: "degrade"`, optional `cache_stable: true`) lists the single bound asset or all explicitly operator-bound assets on multi-asset bindings (legacy `kdna.overview` / `kdna.overview_all` / `kdna.catalog_all` remain callable). Default `presentation` is `"compact"` (`kdna.read.compact/1.2.0`, emitting `catalog[].when`, `section`, sparse brake flags `has_conflict`, `has_qualify`, `has_exception`, `has_calibration`, and `catalog_routing_summary`; pass `presentation: "body"` for uncompacted `kdna.read.model-view/0.2.0`).
3. `kdna.read` (canonical tool name `kdna_read` in direct-API harnesses) accepts flat `judgment_ids` (auto-defaulting `asset_id`, `asset_version`, and `budget_bytes` on a 1-asset binding), multi-asset batch `selections[]` (with `wire_dedup: true`, `cache_stable: true`, `section`, and `max_brake_hops`), bounded `all: true` (single-turn read strictly capped at `<= 25` judgments AND `<= 32,768` UTF-8 bytes; fails closed with `KDNA_READ_ALL_TOO_LARGE` when exceeded), optional `expand_handle` (session `retained-handle:<uuid>`, task `handle:<uuid>`, or direct `"<kind>:<id>"`), or legacy `selection: { asset_id, asset_version, artifact_digest?, judgment_ids }` with optional `budget_strategy: "degrade"`. Returns compact `kdna.read.compact/1.2.0` (`Reality > File` header + boundaries/exceptions/conflict brakes/handles) by default; pass `presentation: "body"`, `"full"`, or `"raw"` to opt out. For out-of-band receipts, prefer opt-in `--receipt-out <abs-path>` so volatile audit metadata never perturbs cached model text.
4. Legacy `kdna.expand` takes **exactly one** of `handle_id` (`retained-handle:<uuid>` from `compact`, `body`, or `overview`), `expand_target` (`"<kind>:<id>"`, e.g. `"example:origins"`), `handle_ref` (from `task` presentation), or `handle` (from `full`/`raw` presentation), plus `budget_bytes` and optional `asset_id` / `artifact_digest` (fails closed with `MCP_ARTIFACT_DIGEST_MISMATCH` on digest mismatch).
5. **Core & lifecycle tools (`@aikdna/kdna-mcp-server@0.12.0`, including default `Reality > File` precedence notice introduced in `0.9.1`)**:
   - `kdna.diff`: read-only structural comparison (`json`/`human`) between two operator-bound assets.
   - `kdna.propose`: builds and validates a non-destructive `kdna.proposal/1.0.0` artifact (`auto_apply_allowed: false`; writes `.proposal.json` only when `--proposal-out-dir` was explicitly configured at startup; never modifies any `.kdna` file).
   - `kdna.reload`: checks bound `--asset` file stats and atomically rotates updated files (e.g. after `kdna activate`), bumping generation and invalidating prior handles.
   - MCP `resources` (`resources/list`, `resources/read`, `resources/subscribe`, `resources/unsubscribe`): exposes read-only `kdna://asset/<asset_id>/{overview,catalog}` and `kdna://slot/<slot_index>/{overview,catalog}` URIs and emits `notifications/resources/updated` / `notifications/resources/list_changed` on rotation.
6. `kdna.cancel` revokes the entire process binding and terminates every bound CLI session.

### Presentation Modes (`compact` / `body` / `full` / `raw` / `task`)

- When `presentation` is omitted, `kdna.read` defaults to `compact` (`kdna.read.compact/1.2.0`, reducing single-judgment payloads by `75–85%` while retaining `Reality > File`, boundaries, exceptions, conflict brakes, and expansion handles), while `kdna.catalog`, `kdna.catalog_all`, and full-handle `kdna.expand` default to `body` (both supporting `budget_strategy: "degrade"`).
- Pass `presentation: "body"` for uncompacted `kdna.read.model-view/0.2.0`, or `presentation: "full"` / `"raw"` when you need the complete uncompacted official Read envelope (full verification, receipt, and 14-field handles).
- Only `presentation: "task"` accepts and requires `view_budget_bytes` (`kdna.mcp.task-presentation/0.1.0` with external `content_aliases`, `verification_summary`, short `handle_ref`, and `audit.audit_ref` retrievable via `kdna.audit`); `budget_strategy: "degrade"` is rejected on `full`, `raw`, and `task` presentations.

## 3. User-Consented Upgrade Protocol

If the pinned CLI coordinate (`@aikdna/kdna-cli@0.50.0`) or installed skill files are missing, unavailable offline, or older than an asset's `compatibility.min_loader_version` (`LOADER_VERSION_UNSUPPORTED`):
1. **Never bypass verification silently**: never use a private parser or raw unzipping.
2. **Explain the mismatch plainly**: report installed skill `version` / `cli_target` (or `kdna doctor --format human`) and run `kdna explain <code>`.
3. **Request explicit user consent for upgrade**:
   - POSIX (macOS / Linux): `bash install.sh --<host> --check` -> `bash install.sh --<host> --upgrade`
   - Windows PowerShell (add `powershell -ExecutionPolicy Bypass -File` on default `Restricted` setups): `.\install.ps1 -<Host> -Check` -> `.\install.ps1 -<Host> -Upgrade`
   - Cross-platform Node.js: `node scripts/install-cross-platform.mjs --<host> --check` -> `node scripts/install-cross-platform.mjs --<host> --upgrade`
   - CLI check: `npx -y @aikdna/kdna-cli@0.50.0 doctor --format human`
