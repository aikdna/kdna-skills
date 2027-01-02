# Changelog

## 0.12.0 (2027-01-02)

- Release `@aikdna/kdna-mcp-server@0.12.0` pinned to `@aikdna/kdna-cli@0.50.0`, `@aikdna/kdna-core@0.39.3`, and `@aikdna/kdna-read@0.16.0` (`kdna.read/0.7.0-candidate`), advancing `MIN_RUNTIME_VERSIONS` to `cli: "0.50.0"`, `core: "0.39.3"`, and `read: "0.16.0"` with same-major forward compatibility (`>= minimum` gated on `container: "0.6.0"` and `read_contract: "kdna.read/0.7.0-candidate"`).
- Add prompt-cache-stable reading (`cache_stable: true` on `kdna.catalog`, `kdna.catalog_all`, `kdna.overview`, `kdna.overview_all`, `kdna.read`, and `kdna.expand`, plus optional `--cache-stable` server startup default) producing byte-identical `content[0].text` across calls with zero per-session handle drift, alongside opt-in out-of-band `kdna.read.receipt/1.0.0` audit logging (`--receipt-out <abs-jsonl>`, mode `0600`, symlink-refused) and opt-in `--emit-meta-receipt` (never emitting `CallToolResult._meta` by default).
- Expand `kdna.read` with single-call multi-asset batch `selections[]`, `wire_dedup: true` (`kdna.read.wire/2`), `section` resolution (with Chinese/Arabic numeral normalization and `KDNA_SECTION_EMPTY` guard), and `max_brake_hops` transitive-brake folding while keeping `tools/list` strictly under `3,200` UTF-8 bytes; unify `kdna.catalog_all` (`compact`) onto `composeMultiAssetCatalog` and propagate `has_calibration` catalog hints across subprocess IPC.
- Sync `kdna-creator`, `kdna-loader`, cross-platform installers (`install.sh`, `install.ps1`, `scripts/install-cross-platform.mjs`), native plugin manifests, and integration guides to `@aikdna/kdna-cli@0.50.0` and `@aikdna/kdna-mcp-server@0.12.0`, shipping `kdna-creator/references/taste-and-design-md.md` in creator installs.

## 0.11.0 (2027-01-01)

- Release `@aikdna/kdna-mcp-server@0.11.0` pinned to live published `@aikdna/kdna-cli@0.49.2`, `@aikdna/kdna-core@0.39.2`, and `@aikdna/kdna-read@0.15.2` (`kdna.read/0.7.0-candidate`), refreshing `mcp-server/vendor/` with the exact live published npm archives while keeping `MIN_RUNTIME_VERSIONS` at `cli: "0.49.0"`, `core: "0.39.0"`, and `read: "0.15.0"`.
- Optimize multi-asset prompt-cache prefix stability across `kdna.catalog` (multi-asset default), `kdna.catalog_all` (`compact`/`body` and `degrade` paths), and `kdna.overview_all`: recursively hoist per-asset volatile fields (`request_id`, `snapshot_id`, duplicate `precedence_notice`, and per-session `handle_id`s) out of `assets[i]` into a single trailing top-level `["request_id", "snapshot_ids"]` pair (`>= 99.5%` cross-session shared byte prefix), and emit a cross-asset static `routing_summary` with unified safety-gate guidance and `zero_selection_states: ["out_of_domain", "asset_metadata_only"]`. Callers that previously read `assets[i].catalog.snapshot_id` should now read top-level `snapshot_ids[i]` (single-asset `kdna.catalog`, `kdna.overview`, and `kdna.read` responses remain unchanged).
- Update `kdna-loader` for unified multi-asset catalog reading with relative-path examples and `kdna-creator` with scope-vs-safety-brake authoring guidance while keeping `kdna-creator/SKILL.md` compact.

## 0.10.3 (2027-01-01)

- Release `@aikdna/kdna-mcp-server@0.10.3` pinned to live published `@aikdna/kdna-cli@0.49.1`, `@aikdna/kdna-core@0.39.1`, and `@aikdna/kdna-read@0.15.1` (`kdna.read/0.7.0-candidate`), keeping `MIN_RUNTIME_VERSIONS` at `cli: "0.49.0"`, `core: "0.39.0"`, and `read: "0.15.0"` for same-minor forward compatibility while refreshing `mcp-server/vendor/` with exact live published npm archives.
- Ship safety-brake abstention gate (scan `catalog[]` for safety/stop/boundary/circuit-breaker entries before returning `selected_ids: []`) and 3-state zero-entry routing (`out_of_domain` vs `asset_metadata_only`) across `kdna-loader`, `polishing-eval`, and `boundary-fidelity`, plus CJK `when` cue weighting (`0.5`) and craft lint false-positive fixes from CLI `0.49.1`.

## 0.10.2 (2026-12-30)

- Release `@aikdna/kdna-mcp-server@0.10.2` pinned to live published `@aikdna/kdna-cli@0.49.0`, `@aikdna/kdna-core@0.39.0`, and `@aikdna/kdna-read@0.15.0` (`kdna.read/0.7.0-candidate`), advancing `MIN_RUNTIME_VERSIONS` to `cli: "0.49.0"`, `core: "0.39.0"`, and `read: "0.15.0"` (same-minor forward compatibility accepts `0.49.x+` while excluding `0.48.x` downgrades and `0.50.x` minor jumps). Refresh `mcp-server/vendor/` with the exact live published npm archives.
- Align `kdna-creator`, `kdna-loader`, cross-platform installers (`install.sh`, `install.ps1`, `scripts/install-cross-platform.mjs`), native plugin manifests, and integration guides to `@aikdna/kdna-cli@0.49.0` (default RFC-0024 Tier-1 plaintext containers, verified local index cache, `quality-contract 1.1.0`, offline authoring/review tools, and prerelease/trace-check improvements).

## 0.10.1 (2026-12-27)

- Release `@aikdna/kdna-mcp-server@0.10.1` pinned to live published `@aikdna/kdna-cli@0.48.1`, `@aikdna/kdna-core@0.38.1`, and `@aikdna/kdna-read@0.14.1` (`kdna.read/0.7.0-candidate`), keeping `MIN_RUNTIME_VERSIONS` at `cli: "0.48.0"`, `core: "0.38.0"`, and `read: "0.14.0"` so same-minor patch updates remain forward-compatible while excluding `0.47.x` downgrades and `0.49.x` minor jumps. Refresh `mcp-server/vendor/` with the exact live published npm archives.
- Preserve Step 1 catalog routing hints (`catalog_routing_summary`, `when`, `section`, sparse brake flags) across the `ReadSession` subprocess JSON IPC boundary without leaking internal fields, switch `kdna.catalog` and catalog resource default presentation to `compact` (preserving explicit `presentation: "body"` compatibility), align `operator-binding.mjs` single-file cap to unified `16 MiB` and `read-session.mjs` stdout buffer ceiling to `25 MiB` with `O(N)` chunked line framing, and move volatile `request_id` / `snapshot_id` keys to the JSON tail across `kdna.catalog`, `kdna.read`, `kdna.overview`, `kdna.expand`, and `resources/read` for prompt-cache prefix stability (`>=90%` shared byte prefix).
- Eliminate double-counting of `precedence_notice` header overhead under `0.14.1` compact degrades (`0 B` extra overhead while keeping `0.14.0` compatibility), aggregate per-slot floors plus wrapper overhead honestly on multi-asset `catalog_all` `READ_BUDGET_INSUFFICIENT`, generalize the `Reality > File` preamble, and add fail-soft post-publish npmmirror synchronization in `publish.yml`.
- Upgrade `kdna-creator` (`references/co-creation-craft.md`) with the four-stage verification gate, anti-jargon/meta-evolution separation + `kdna.test-suite/1.1` example, quality-tier honesty, and `~12 MiB` protected plaintext ceiling guidance; add zero-dependency `evals/polishing-eval/` runner/validator and native plugin/marketplace manifests (`.claude-plugin/`, `.agents/plugins/`, `.codex-plugin/`, `plugin.json`) with security-invariant validation tests.

## 0.10.0 (2026-12-23)

- Release `@aikdna/kdna-mcp-server@0.10.0` pinned to live published `@aikdna/kdna-cli@0.48.0`, `@aikdna/kdna-core@0.38.0`, and `@aikdna/kdna-read@0.14.0` (`kdna.read/0.7.0-candidate`), raising `MIN_RUNTIME_VERSIONS` to `cli: "0.48.0"`, `core: "0.38.0"`, and `read: "0.14.0"` (same-minor forward compatibility accepts `0.48.x+` while blocking `0.47.x` downgrades and `0.49.x` minor jumps). Refresh `mcp-server/vendor/` with the exact live published npm archives.
- Clean up `kdna-creator` guidance and references to align with single-source `kdna.quality-contract/1` (`focus` unit/word limits excluding punctuation/whitespace, natural-language question craft rules, mandatory Stage A human bare-list sign-off, three-tier `FORMAT_VALID` / `CRAFT_CHECKED` / `HUMAN_APPROVED` gates, and prohibition of mechanical truncation, fabricated edges, and silent auto-adoption).
- Upgrade `kdna-loader` and MCP catalog reading to preserve and guide routing via Step 1 lightweight cues (`when`, `section`, sparse brake flags `has_conflict` / `has_qualify` / `has_boundary` / `has_exception`, and `catalog_routing_summary`) alongside full backward compatibility with legacy envelopes; add `mcp-server/test/catalog-routing-hints.test.mjs`.
- Harden `install.sh` legacy drift detection and clean-upgrade coverage (including unversioned legacy `kdna-loader` installs) while preserving single-host explicit-opt-in isolation.

## 0.9.4 (2026-12-20)

- Release `@aikdna/kdna-mcp-server@0.9.4` with its sole direct dependency pinned to live published `@aikdna/kdna-cli@0.47.12` (alongside live published `@aikdna/kdna-core@0.37.18` and `@aikdna/kdna-read@0.13.12`, `kdna.read/0.7.0-candidate`), keeping `MIN_RUNTIME_VERSIONS.cli = "0.47.7"` plus Core/Read minimums `0.37.16` / `0.13.10` so same-minor patch updates remain forward-compatible while excluding `0.48.x`. Refresh the offline vendored archives inside `mcp-server/vendor/` with the exact live published npm tarballs (`aikdna-kdna-core-0.37.18.tgz`, `aikdna-kdna-read-0.13.12.tgz`, `aikdna-kdna-cli-0.47.12.tgz`).
- Add bounded `all: true` support to `kdna.read` with a strict dual guard (`<= 25` judgments AND `<= 32,768` UTF-8 bytes / `32 KiB`) enforced across all presentation modes (`compact`, `body`, `full`, `raw`, and uncommitted `prepareTask` `task`), failing closed with `KDNA_READ_ALL_TOO_LARGE` and two-step `kdna.catalog` -> `kdna.read` guidance when either bound is exceeded while keeping `tools/list` compact.
- Fix Antigravity skill placement across `install.sh`, `install.ps1`, and `scripts/install-cross-platform.mjs` to target Antigravity's canonical `~/.gemini/config/skills` (`%USERPROFILE%\.gemini\config\skills`) directory while keeping all symlink/reparse-point refusal guards intact, and update `integrations/antigravity/README.md` to `~/.gemini/config/mcp_config.json`.
- Fix OpenCode `2.5.1+` / `2.6.5` MCP configuration generation and non-destructive JSON merging across `install.ps1`, `scripts/install-cross-platform.mjs`, and `integrations/opencode/README.md` to emit and deeply merge `mcp.servers.kdna` (preserving top-level keys, sibling `mcp.*` keys, and sibling `mcp.servers.*` entries).
- Sync documentation and host integration guides to `@aikdna/kdna-cli@0.47.12`, `@aikdna/kdna-mcp-server@0.9.4`, `aikdna==0.9.2`, `KDNA Reader v0.3.11`, `KDNA Work v0.2.1`, and *AIKDNA Whitepaper* `2.2.1`, add a 1-prompt quickstart block to `README.md` / `README.zh.md`, add `integrations/claude-desktop/README.md`, and refresh local non-LLM host verification observations in `docs/agent-support-matrix.json` (Claude Code `2.1.301`, Cursor Agent CLI `2025.08.22-82fb571`, OpenCode `2.6.5`, and Antigravity CLI `1.5.32`).

## 0.9.3 (2026-12-16)

- Release `@aikdna/kdna-mcp-server@0.9.3` with its sole direct dependency pinned to live published `@aikdna/kdna-cli@0.47.11` (alongside `@aikdna/kdna-core@0.37.17` and `@aikdna/kdna-read@0.13.11`, `kdna.read/0.7.0-candidate`), keeping `MIN_RUNTIME_VERSIONS.cli = "0.47.7"` plus Core/Read minimums `0.37.16` / `0.13.10` so same-minor patch updates remain forward-compatible while excluding `0.48.x`. Refresh the offline vendored CLI archive inside `mcp-server/vendor/` with the live published npm archive `aikdna-kdna-cli-0.47.11.tgz`.
- Add `--help` / `-h` (usage summary, exit `0`) and `--version` / `-v` (`0.9.3`, exit `0`) to `kdna-mcp`, and emit both deterministic error codes and readable `error.message` descriptions to stderr on startup argument/binding errors.
- Switch `kdna.read` default presentation to `compactReadResult` (`kdna.read.compact/1.2.0`), cutting default single-judgment payload size by `75–85%` (e.g. `~89–155 KB` down to `< 20 KB` on 40+ judgment works) while preserving 100% of the `Reality > File` `precedence_notice`, boundaries, conditional exceptions, conflict brakes, `loaded_judgment_ids`, and expansion handles. Preserve explicit opt-outs via `presentation: "raw"`, `"full"`, `"body"`, and `"task"`.
- Complete the 4 core tools' `tools/list` JSON Schemas (`budget_strategy`, `selection`, `presentation`, `view_budget_bytes`, digest/trace fields) in a compact tool list while preserving all 10 legacy `tools/call` aliases, MCP `2026-07-28` / `2025-*` / `2024-11-05` protocol negotiation, stateless `_meta` mode, and `server/discover`.
- Add zero-plaintext-on-disk password sources to `kdna-mcp`: global `--password-keychain <service[:account]>`, `--password-cmd <cmd>`, `--password-slot-index <0-15>`, and per-asset `--asset-password-keychain <spec>`, `--asset-password-cmd <cmd>`, `--asset-slot-index <0-15>`, reusing CLI `src/password-sources.js` (`shell: false`), enforcing fail-closed mutual exclusion and shell-metacharacter rejection, and delivering resolved secrets to CLI child processes purely in memory (anonymous pipe FD on POSIX / per-child private env on Windows) with zero plaintext temporary password copies on disk and immediate buffer zeroing.
- Update `kdna-loader` guidance with the small-vs-large consumption split (`<= 20–25` judgments / multi-turn thinking-model sessions vs `> 25` judgments / multi-asset two-step selection) and `--password-keychain` / `--password-cmd` usage, while keeping default Claude Code hooks (`integrations/claude-code/hooks.json`) warn-only (`exit 0`, zero `--strict`).

## 0.9.2 (2026-12-15)

- Release `@aikdna/kdna-mcp-server@0.9.2` with its sole direct dependency pinned to `@aikdna/kdna-cli@0.47.10` (alongside `@aikdna/kdna-core@0.37.17` and `@aikdna/kdna-read@0.13.11`, `kdna.read/0.7.0-candidate`), keeping `MIN_RUNTIME_VERSIONS.cli = "0.47.7"` plus Core/Read minimums `0.37.16` / `0.13.10` so same-minor patch updates remain forward-compatible while excluding `0.48.x`. Refresh the offline vendored CLI archive inside `mcp-server/vendor/` with `aikdna-kdna-cli-0.47.10.tgz`.
- Slim default MCP `tools/list` from `13` tools (`18,172` bytes) to `4` core tools (`kdna.catalog`, `kdna.read`, `kdna.diff`, `kdna.propose`; `2,225` bytes, `-87.8%` reduction) while preserving 100% backward-compatible `tools/call` dispatch for all legacy tool names (`kdna.overview`, `kdna.overview_all`, `kdna.catalog_all`, `kdna.expand`, `kdna.reload`, `kdna.audit`, `kdna.binding-status` / `kdna.binding_status`, `kdna.inspect`, `kdna.cancel`).
- Upgrade `kdna.catalog` to accept optional `view: "catalog" | "overview"` and list all explicitly operator-bound assets when `asset_id` is omitted on multi-asset bindings (zero directory scanning), and upgrade `kdna.read` to accept flat `judgment_ids` (auto-defaulting `asset_id`, `asset_version`, and `budget_bytes` on single-asset bindings) and optional `expand_handle` while keeping legacy `selection` callers intact.
- Upgrade MCP protocol version negotiation to `2026-07-28` (`SUPPORTED_PROTOCOL_VERSIONS = ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"]`, echoing supported versions and negotiating `2026-07-28` for unknown/newer requests), preserve `_meta` cleanly, and support `2026-07-28` stateless `_meta` calls (`_meta: { protocolVersion: "2026-07-28" }`) and stateless `server/discover` without weakening legacy `initialize` readiness or operator-binding boundaries.
- Keep default Claude Code hooks (`integrations/claude-code/hooks.json`) warn-only (`exit 0`, zero `--strict`), and align skills, installers, Host integration guides, and `docs/agent-support-matrix.json` to `@aikdna/kdna-cli@0.47.10` and `@aikdna/kdna-mcp-server@0.9.2`.

## 0.9.1 (2026-12-15)

- Release `@aikdna/kdna-mcp-server@0.9.1` with its sole direct dependency pinned to published `@aikdna/kdna-cli@0.47.9` (alongside published `@aikdna/kdna-core@0.37.17` and `@aikdna/kdna-read@0.13.11`, `kdna.read/0.7.0-candidate`), keeping `MIN_RUNTIME_VERSIONS.cli = "0.47.7"` plus Core/Read minimums `0.37.16` / `0.13.10` so same-minor patch updates remain forward-compatible while excluding `0.48.x`. Refresh the offline vendored CLI archive inside `mcp-server/vendor/` from the exact published npm tarball `aikdna-kdna-cli-0.47.9.tgz`.
- Ship the default 1-sentence `Reality > File` precedence notice on model-facing read views (`kdna.overview`, `kdna.overview_all`, `kdna.catalog`, `kdna.catalog_all`, `kdna.read`, `kdna.expand`) to curb Step-2 rule rigidity when live observable facts contradict stale file premises.
- Fix default Claude Code hooks (`integrations/claude-code/hooks.json`) to run warn-only / non-blocking (`exit 0`, removing `--strict` from default `SessionStart` and `PreToolUse`) so non-KDNA repositories or workspaces without `kdna.lock` are never blocked on `Bash`, `Write`, or `Edit`; explicit opt-in `--strict` remains fail-closed (`exit 2`). Harmonize `kdna.lock/1.0.0` & `kdna.lock/1.1.0` schema validation and error codes (`KDNA_LOCK_INVALID_SCHEMA`, `KDNA_LOCK_INVALID`, `KDNA_LOCK_DIGEST_MISMATCH`, `KDNA_LOCK_SYMLINK_REFUSED`, `KDNA_LOCK_TOO_LARGE`) with `kdna resolve --lock`.
- Align `kdna-creator`, `kdna-loader`, references, installers (`install.sh`, `install.ps1`, `scripts/install-cross-platform.mjs`), Host integration guides, and `docs/agent-support-matrix.json` to `@aikdna/kdna-cli@0.47.9`, `@aikdna/kdna-mcp-server@0.9.1`, *AIKDNA Whitepaper* `2.2.0` (`44` judgments), and `KDNA Reader v0.3.10` while preserving historical date-stamped host observation records factually.

## 0.9.0 (2026-12-13)

- Release `@aikdna/kdna-mcp-server@0.9.0` with its sole direct dependency pinned to published `@aikdna/kdna-cli@0.47.8` (alongside published `@aikdna/kdna-core@0.37.17` and `@aikdna/kdna-read@0.13.11`, `kdna.read/0.7.0-candidate`), keeping `MIN_RUNTIME_VERSIONS.cli = "0.47.7"` plus Core/Read minimums `0.37.16` / `0.13.10` so the same-minor runtime guard accepts patch updates without allowing a `0.48.x` minor jump. Refresh the twelve offline vendored archives inside `mcp-server/vendor/` from the exact published npm tarballs.
- Add read-only MCP `resources` (`kdna://asset/<asset_id>/overview`, `kdna://asset/<asset_id>/catalog`, `kdna://slot/<slot_index>/overview`, `kdna://slot/<slot_index>/catalog`, `subscribe: true`, `listChanged: true`), safe `kdna activate` stat-rotation hot-refresh with generation handle invalidation, `kdna.reload`, `kdna.diff`, non-destructive `kdna.propose` (`auto_apply_allowed: false`, writing `.proposal.json` only when explicit `--proposal-out-dir` is configured at startup), and per-bound-asset FIFO session queueing with `notifications/cancelled` handling; prior published MCP `0.8.11` notes remain clearly separated in Host integration docs.
- Add cross-platform zero-bash Node.js and Windows PowerShell installers (`scripts/install-cross-platform.mjs`, `install.ps1`) plus WorkBuddy coverage across all 7 Host integration guides, preserving `codex` (`0.154.0`) as the sole observed Host and other 6 Hosts as `unassessed` in `docs/agent-support-matrix.json`.
- Harden `scripts/kdna-agent-hook.mjs` so `pre-tool-use --strict` and `session-start --strict` fail closed: an absent, invalid, unreadable, or symlinked `kdna.lock`, an unhashed entry lacking `artifact_digest`/`sha256` (`lock_invalid` / `KDNA_LOCK_MISSING_DIGEST`), missing locked bytes, or a digest mismatch now exits `2`; a verified digest-pinned baseline still returns `high_risk_reminder` with exit `0`. The shipped Claude Code `hooks.json` enables `--strict` for `PreToolUse`.

## 0.8.11 (2026-12-08)

- Bump `@aikdna/kdna-mcp-server@0.8.11` direct runtime dependency and offline vendored graph to published `@aikdna/kdna-cli@0.47.7`, `@aikdna/kdna-core@0.37.16`, and `@aikdna/kdna-read@0.13.10` (`kdna.read/0.7.0-candidate`, same-minor forward compatible with `CLI 0.47.8+`).
- Add Official MCP Registry ownership verification (`"mcpName": "io.github.aikdna/kdna-mcp-server"`), expanded npm discoverability `keywords`, and validated `mcp-server/server.json` (`2025-12-11` Official MCP Registry schema) packaged cleanly inside `@aikdna/kdna-mcp-server@0.8.11`.
- Refresh `README.md` / `README.zh.md` collaboration framing (empowering Guardrail 1, moving 16-method role references out of top bullets, adding a 5th starter prompt for distilling recent experience and `preference_shift` into a reviewable `kdna diff` candidate) and align `docs/dual-layer-wiki-and-kdna.md` exemplar URL/license to canonical `code-review-system` (`Apache-2.0`).

## 0.8.10 (2026-12-07)

- Align `@aikdna/kdna-mcp-server@0.8.10` minimum runtime floor and offline vendored graph to published `@aikdna/kdna-cli@0.47.5`, `@aikdna/kdna-core@0.37.15`, and `@aikdna/kdna-read@0.13.9` (`kdna.read/0.7.0-candidate`), maintaining same-minor forward compatibility (`>=0.47.5`, `>=0.37.15`, `>=0.13.9`, including `@aikdna/kdna-cli@0.47.6`) without single-commit `bindingBytes` SHA-256 lockstep.
- Add `kdna.overview` and `kdna.overview_all` (`kdna.read.overview/1.0.0`) for single-call bounded whole-asset orientation (`worldview`, `value_order`, `boundaries`, `misuse`, `conflicts`, `revisions`, `shared_declarations`, `sources`, `examples`, `counts`, `trust`, `attested: {A,C,E}`), executing inside the CLI `--session` subprocess to preserve full `WeakMap` overview metadata and issued session `handle_id` mappings.
- Add `budget_strategy?: "strict" | "degrade"` across `kdna.overview`, `kdna.overview_all`, `kdna.catalog`, `kdna.catalog_all`, `kdna.read`, and `kdna.expand` (`presentation: "body"` only; fails closed on `presentation: "full"` or `"task"` and on budgets below Tier-0 safety `floor_bytes`).
- Upgrade `kdna.expand` to accept `handle_id` (`retained-handle:<uuid>` from default `body` or `overview` responses) and `expand_target` (`<kind>:<id>`, e.g. `example:origins`, `source:s1`, `revision:2.1.0`) alongside `handle` and `handle_ref`, with target-scoped compact projection, optional `asset_id` + `artifact_digest` bilingual disambiguation, and fail-closed `MCP_ARTIFACT_DIGEST_MISMATCH` enforcement.
- Upgrade `kdna-loader` and `kdna-creator` to `0.47.5` (`@aikdna/kdna-cli@0.47.5` + `@aikdna/kdna-mcp-server@0.8.10`), add `docs/dual-layer-wiki-and-kdna.md` and `docs/host-consumption-and-streaming.md`, and harden `scripts/check-current-names.mjs` against private/retired repository leaks, local machine paths, and retired brand names.

## 0.8.9 (2026-12-06)

- Fix Day-0 `MCP_RUNTIME_INVALID` on global co-installs (`npm install -g @aikdna/kdna-cli @aikdna/kdna-mcp-server`) by resolving `@aikdna/kdna-core` and `@aikdna/kdna-read` strictly through `@aikdna/kdna-cli`'s own `createRequire` graph, loading `model-view` from that same CLI-resolved Read installation, and maintaining same-minor forward compatibility (`>=0.47.4`, `>=0.37.14`, `>=0.13.8`) without brittle single-commit `bindingBytes` SHA-256 lockstep while remaining fail-closed against real diamond Core splits (identical Core `realpathSync` between CLI and Read), downgrades, tuple drift, and symlink escapes.
- Codify the pre-`1.0` compatibility boundary: `@aikdna/kdna-core`, `@aikdna/kdna-read`, and `@aikdna/kdna-cli` use 3-package exact-pin atomic lockstep releases until `1.0` ABI stabilization, while `@aikdna/kdna-mcp-server` declares `@aikdna/kdna-cli@0.47.4` as its sole direct dependency (removing all 11 duplicated transitive pins and `overrides` from published `mcp-server/package.json` while retaining the exact 12-archive offline lockfile graph for hermetic CI).
- Add `artifact_digest` pass-through across `kdna.inspect`, `kdna.catalog`, `kdna.catalog_all`, `kdna.read`, and `kdna.expand` (`handle_ref` and full `handle`) to disambiguate bilingual editions sharing `(asset_id, asset_version)` and fail closed with `MCP_ARTIFACT_DIGEST_MISMATCH` on digest mismatch.
- Align skills and docs to CLI `0.47.4`, Core `0.37.14`, Read `0.13.8`, and canonical *AIKDNA Whitepaper* `v2.1.0` (`40` judgments).

## 0.8.8 (2026-12-04)

- Pin CLI `0.47.3` so protected reads honor an explicit zero-byte budget.
- Keep Core `0.37.13` and Read `0.13.7` bound to their published archives.

## 0.8.7 (2026-12-04)

- Binds CLI `0.47.2`, Core `0.37.13`, and Read `0.13.7`.
- Supports operator-bound credentials for individual protected files in a mixed allowlist.

## 0.8.6 (2026-12-02)

- Release `@aikdna/kdna-mcp-server@0.8.6` pinned to published
  `@aikdna/kdna-cli@0.47.1` alongside `@aikdna/kdna-core@0.37.12` and
  `@aikdna/kdna-read@0.13.6` (`kdna.read/0.7.0-candidate`) on native container
  `0.6.0`:
  - Inherits `@aikdna/kdna-cli@0.47.1`'s generalized `KDNA_ARGUMENT_CONFLICT`
    `Next:` remediation guidance across all argument conflict reasons.
  - Publishes the updated `mcp-server/README.md` matching repeatable OS-`argv`
    `--asset` allowlists (`MAX_BOUND_ASSETS = 16`, `kdna.catalog_all`, zero
    directory scanning, no mid-process rebinding) guarded by
    `mcp-server/test/readme-contract.test.mjs`.
  - Refreshes the pinned CLI `public-contract-binding.json` SHA-256 to
    `24fda4a8a3373aa0a301c0bb06b9989e3db6a30299ba6f5a93acf46f0d609d68`.
- Align `kdna-loader`, `kdna-creator`, `install.sh`, Host integration guides,
  and `docs/agent-support-matrix.json` with `@aikdna/kdna-cli@0.47.1` and
  `@aikdna/kdna-mcp-server@0.8.6`.

## 0.8.5 (2026-11-30)

- Promote `@aikdna/kdna-mcp-server` to stable release coordinate `0.8.5` aligned
  with published `@aikdna/kdna-cli@0.47.0`, `@aikdna/kdna-core@0.37.12`, and
  `@aikdna/kdna-read@0.13.6` (`kdna.read/0.7.0-candidate`) on native container
  `0.6.0`:
  - Inherits the ~22× smaller Core/Read packages and excludes offline
    `vendor/*.tgz` from the published npm tarball (`10` packed files, `<120 KiB`
    unpacked).
  - Supports repeatable operator OS-`argv` `--asset <path>` multi-asset
    allowlists (bounded to 16 distinct canonical `.kdna` files, zero directory
    scanning), exposing `kdna.catalog_all` (fail-closed, zero partial success),
    `asset_id`-routed `kdna.read` / `kdna.catalog` / `kdna.inspect` /
    `kdna.expand` / `kdna.audit`, per-asset isolated CLI sessions, and full
    multi-asset revocation on `kdna.cancel`.
  - Updates `task` presentation (`reading-views.mjs`) to accept the official
    `@aikdna/kdna-read@0.13.6` `catalog_overview` field and safely isolate
    stopped-slot lookups in `hasAudit()` / `hasHandle()`.
  - Refreshes the pinned CLI `public-contract-binding.json` SHA-256 to
    `ad83927304f7c7f3dece9646c9a73df46af85ddefab68798df7cc9e4d7b4dcdb`.
- Align `kdna-loader`, `kdna-creator`, `install.sh` (`--check` / `--upgrade`),
  Host integration guides, and `docs/agent-support-matrix.json` with
  `@aikdna/kdna-cli@0.47.0` (`kdna doctor`, `kdna explain`, `--section`,
  `--assets`, preserved closure constraints, and `deferred_summary`).

## 0.8.4 (2026-11-24)

- Fix `kdna.catalog` `budget_bytes` trap in `@aikdna/kdna-mcp-server@0.8.4`
  (pinned to `@aikdna/kdna-cli@0.45.2`, `@aikdna/kdna-core@0.37.11`, and
  `@aikdna/kdna-read@0.13.5` on native container `0.6.0`):
  - Make `budget_bytes` optional on `kdna.catalog` (defaulting to `1000000`
    bytes, matching `@aikdna/kdna-cli`'s `catalog` default) and document
    recommended thresholds directly in the `tools/list` schema.
  - For `kdna.catalog` in default `body` presentation (`budget_bytes > 0`),
    fetch the raw official envelope under an internal `4000000`-byte ceiling
    and enforce the caller's `budget_bytes` against the projected body response
    (failing closed with `MCP_BODY_VIEW_BUDGET_EXCEEDED` if exceeded), so
    multi-judgment works whose raw catalog envelope exceeds `200000` bytes
    (such as *KDNA Whitepaper* `v1.0.2`) succeed cleanly with both `{}` and
    `{"budget_bytes": 200000}` while `presentation: "full"` and `"task"` keep
    strict official-envelope budgeting.
- Fix stale CLI public contract binding SHA-256 in `mcp-server/README.md` to
  `29a3b8531f3c18aa0f9d86448ea29fead88e69de78aa248e9fbda3db1fa00186` and add
  stdio regression tests covering >200 KiB raw catalogs and omitted
  `budget_bytes`.

## 0.8.3 (2026-11-20)

- Promote `@aikdna/kdna-mcp-server` to stable release coordinate `0.8.3` aligned
  with `@aikdna/kdna-cli@0.45.2`, `@aikdna/kdna-core@0.37.11`, and
  `@aikdna/kdna-read@0.13.5` (`kdna.read/0.7.0-candidate`) on native container
  `0.6.0`.
- Refresh `install.sh`, vendored CLI archive (`aikdna-kdna-cli-0.45.2.tgz`), and
  contract binding digest so `source-pack` `evidence.output.A` chains across
  consecutive revisions.

## 0.8.2 (2026-11-20)

- Promote `@aikdna/kdna-mcp-server` to stable release coordinate `0.8.2` aligned
  with `@aikdna/kdna-cli@0.45.1`, `@aikdna/kdna-core@0.37.11`, and
  `@aikdna/kdna-read@0.13.5` (`kdna.read/0.7.0-candidate`) on native container
  `0.6.0`.
- Align `install.sh` CLI guidance with `@aikdna/kdna-cli@0.45.1` and document
  unsigned `checksums.json` regeneration on `kdna source-pack` alongside
  `.authored.json` `kdna create` revision workflows in `kdna-creator`.
- Refresh vendored CLI archive (`aikdna-kdna-cli-0.45.1.tgz`), lockfile
  integrity, and registry dependency guard coordinates.

## 0.8.1 (2026-11-20)

- Promote `@aikdna/kdna-mcp-server` to stable release coordinate `0.8.1` aligned
  with `@aikdna/kdna-cli@0.45.0`, `@aikdna/kdna-core@0.37.11`, and
  `@aikdna/kdna-read@0.13.5` (`kdna.read/0.7.0-candidate`) on native container
  `0.6.0`.
- Align GitHub Release tag verification (`kdna-mcp-server-0.8.1`), pack evidence
  validation, and registry dependency integrity guards across all twelve pinned
  runtime packages, plus Windows mixed-case runtime child-environment
  preservation and non-POSIX `O_NOFOLLOW` compatibility.
- Update `kdna-creator`, `kdna-loader`, Host integration guides, and
  `docs/agent-support-matrix.json` for `@aikdna/kdna-cli@0.45.0` (`kdna review`
  one-page author review sheet, clean `kdna diff --format human` / `--verbose`
  with downstream impact summary and zero tail truncation, and plain-language
  author revision loop).

## 0.8.0 (2026-11-18)

- Promote `@aikdna/kdna-mcp-server` to stable release coordinate `0.8.0` aligned
  with `@aikdna/kdna-cli@0.44.0`, `@aikdna/kdna-core@0.37.11`, and
  `@aikdna/kdna-read@0.13.5` (`kdna.read/0.7.0-candidate`) on native container
  `0.6.0`.
- Align GitHub Release tag verification (`kdna-mcp-server-0.8.0`), pack evidence
  validation, and registry dependency integrity guards across all twelve pinned
  runtime packages.
- Update `kdna-creator`, `kdna-loader`, Host integration guides, and
  `docs/agent-support-matrix.json` for `@aikdna/kdna-cli@0.44.0` (`unprotect`,
  `source-open --output`, ASCII `method_roles`, default `other` method
  preservation) and *KDNA Whitepaper* `1.0.2`.

## 0.8.0-rc.native-sections.3 (local release candidate)

- Re-pin the fixed runtime graph to the released CLI 0.43.2 with Core 0.37.9
  and Read 0.13.3: the checked archives, the lock, the runtime binding digest,
  the release-contract facts and every integration guide move together in one
  batch.
- Record the npm coordinate's retirement in the server README: the
  `@aikdna/kdna-mcp-server` registry entry now serves the 0.5.1 notice and is
  not an installation path; the Git channel remains the delivery channel.

## 0.5.1 (2026-10-15)

- Retire this npm coordinate: `@aikdna/kdna-mcp-server@0.5.1` carries only the
  retirement notice — its `kdna-mcp` bin prints the notice and exits non-zero.
  The current MCP server stays a source release candidate delivered from the
  Git channel `aikdna/kdna-skills`; this coordinate is not an install path and
  the supported stable npm surface stays the five stable packages.
- Mark the historical versions `0.1.0`–`0.5.0` deprecated with the same notice
  already carried by `0.5.0` since 2026-10-12.

## 0.8.0-rc.native-sections.2 (local release candidate)

- Re-pin the fixed runtime graph to the released CLI 0.42.0 with Core 0.37.6
  and Read 0.13.0: the checked archives, the lock, the runtime binding digest
  and every integration guide move together in one batch.
- Carry the session on the CLI's explicit raw library envelope and project per
  request with the official Read projection, so the adapter's default body
  folds the non-selected closure members behind their issued handles exactly
  as the CLI prints them — re-projecting the full surface could not, because
  that surface intentionally no longer carries the reduction machinery.
- Keep the default body and full presentation shapes; the task presentation
  reads the same complete envelope fields.

## 0.7.0-rc.component-semantics.1 (local release candidate)

- Replace the workspace flow with one operator-bound local file and the exact
  CLI 0.38.0-rc.component-semantics.1, Core 0.24.0-rc.component-semantics.2 and
  Read 0.3.0-rc.component-semantics.2 graph. Preserve canonical selections,
  mandatory closure, same-session expansion, full responses and cancellation.
- Include all twelve required dependency archives and an offline packed-consumer
  generator. Test the installed process with an empty cache and reject drift in
  the source manifest, lock and archives.
- Update Creator guidance for the Studio CLI 0.13.0-rc.components.1 live session,
  current component inputs and separate adoption channel. Remove obsolete
  persistent-resume instructions from Host guides.
- Make the CLI installer use the same fixed local offline graph and show
  current inspect/read commands. Skill copying does not imply Host activation.
- Keep named Host support unassessed and npm publication disabled for this RC.

## 0.5.0 (2026-07-22)

- Replace global discovery and task-ranking tools with a thin workspace
  status/resolver/load adapter that consumes only user-approved attachments.
- Delegate every file and workspace operation to the exact merged
  `@aikdna/kdna-cli@0.36.0` candidate and its single
  `@aikdna/kdna-core@0.21.0` runtime; the MCP package no longer implements
  parallel Core logic.
- Re-pin the retained CLI candidate after one-shot explicit-file loading became
  state-free by default and opt-in audit receipts stopped exposing source
  paths; the MCP tool surface and workspace schema are unchanged.
- Re-pin the engineering-closure CLI tar to its exact 31-file release surface:
  no Eval dependency, retired command source, global Store path, or bundled
  legacy Skill is present. The retained process Host contract is available
  only through the approved explicit-file `load`/`plan-load` commands.
- Remove password, password-presence, and caller-supplied entitlement inputs
  from MCP so credentials cannot enter tool arguments or logs and callers
  cannot manufacture authorization.
- Make `load`, `ask`, `skip`, and `block` visible with exact identity, version,
  digest, scope, reason, authorization, integrity, and CLI control commands.
- Add hostile tests for unapproved global files, attachment conflicts,
  corrupted snapshots, nested and simultaneous workspaces, immutable records,
  pinned runtime execution, Host-root escapes, sterile errors, and private
  task-file cleanup.
- Verify the same approved workspace through real Codex `0.144.3` and OpenCode
  `1.18.4` MCP sessions: both reported the same identity, digest, scope,
  authorization, integrity, load reason, Capsule type, and out-of-scope skip.
- Make the Skill installer require exactly one explicitly selected Host; remove
  Host detection, install-all behavior, and automatic legacy-file deletion.
- Keep this checkpoint candidate-only. Registry publication remains blocked
  until the exact CLI and Core dependencies are independently published and
  the release lock is regenerated from official registry artifacts.

## 0.4.2 (2026-07-15)

- Bind MCP discovery, authorization planning, verification, matching, and
  Runtime Capsule loading to the published KDNA Core 0.20.0 registry artifact
  while keeping the six-tool surface and the loader's conservative defaults.
  Core 0.20.0 is a formal registry release; MCP 0.4.2 remains a source
  checkpoint until its own publication.
- Use the current container, payload-profile, Runtime Capsule, and KDNA Agent
  Host compatibility coordinates. The MCP bridge returns a Capsule but does
  not claim Host execution or fabricate receipts or Judgment Traces.
- Fail closed when an official CLI fallback exits unexpectedly or returns an
  invalid LoadPlan, and isolate malformed local assets during discovery.
- Add exact Core-candidate, current-name, packed-artifact, hostile-input, and
  immutable-workflow gates for the source checkpoint.
- Honor `maxDepth: 0` as a root-only local inventory, constrain depth to
  non-negative integers, return canonical JSON-RPC protocol errors, and report
  tool execution failures through MCP `isError` results.
- Bind future npm publication to one stable GitHub Release, its exact tag and
  commit, a clean source tree, the finalized changelog entry, and the exact
  independently verified tarball with provenance.
- Fail closed on registry lookup, authentication, timeout, malformed output,
  or an existing-version artifact collision; only a target-bound E404 may
  authorize a new publication.

## 2026-07 (MCP v0.4.1)

- Run MCP asset discovery, LoadPlan authorization, and Runtime Capsule loading
  on KDNA Core 0.17.0 so current hosts do not execute a nested Core 0.16 copy.
- Revalidate local discovery, credential forwarding, Core planning, official
  CLI fallback, and JSON-RPC error identity against the current Core runtime.

## 2026-07 (MCP v0.4.0)

- Remove the hidden legacy `kdna.available` MCP method so the advertised tool
  list and callable surface are identical.
- Preserve JSON-RPC request IDs on tool failures and pass password and
  entitlement inputs through the current `kdna.load` contract.
- Make MCP release readiness reject dirty inputs and version tags that do not
  point to the current commit.
- Align MCP loading with KDNA Core 0.16.0 and the current account/device
  entitlement and Runtime Capsule contract.

## 2026-07 (MCP v0.3.1; superseded by 0.5.0 visibility contract)

- Make silent application a hard loader rule after local Codex, Claude Code,
  and OpenCode field validation found that one Agent disclosed the asset even
  when the user explicitly requested no tool narration.

## 2026-07 (MCP v0.3.0)

- Move the MCP server to the single current Core API and CBOR fixtures.
- Return Runtime Capsules instead of reading or rendering raw payload content.
- Rewrite the loader contract around toolchain-only parsing, single-asset
  default, and explicit Cluster mode.

## 2026-06

- kdna-loader skill updated for the packaged KDNA runtime.
- install script updated to install @aikdna/kdna-cli.

## 2026-06 (v0.2.4)

- MCP server: add prepublishOnly gate with release-check.
- Add CODEOWNERS, DCO, CI workflow.
- Shell script linting fixes.

## 2026-05 (v0.2.0)

- Initial public release of kdna-loader skill and MCP server.
- Cross-agent support: Claude Code, Codex, OpenCode, Cursor.
