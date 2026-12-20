# KDNA with Claude Code

Runtime coordinates: `@aikdna/kdna-mcp-server@0.9.3` / `@aikdna/kdna-cli@0.47.11` / Core `0.37.17` / Read `0.13.11` (contract `kdna.read/0.7.0-candidate`). Non-LLM local check on `Claude Code 2.1.301` (2026-12-15) verified live MCP `0.9.0` stdio connection (`Connected`); interactive model turns remain unverified in [`docs/agent-support-matrix.json`](../../docs/agent-support-matrix.json).

## 1. Install Both KDNA Skills (`kdna-loader` + `kdna-creator`)

From a `kdna-skills` checkout, install both Skills into Claude Code (`~/.claude/skills/` on macOS/Linux; `%USERPROFILE%\.claude\skills\` on Windows):

```sh
# macOS / Linux:
bash install.sh --claude
# Cross-platform zero-bash Node.js (macOS / Linux / Windows):
node scripts/install-cross-platform.mjs --claude
```

```powershell
# Windows PowerShell:
.\install.ps1 -Claude
```

- Pass `--only loader` (`-Only loader`) or `--only creator` (`-Only creator`) to install a single Skill.
- Pass `--upgrade` (`-Upgrade`) or `--force` (`-Force`) when updating an existing checkout.
- Skill placement places `kdna-loader/` (`SKILL.md`, `references/cli-and-mcp-workflows.md`, `references/multi-asset-and-epistemic-rules.md`) and `kdna-creator/` (`SKILL.md`, `agents/openai.yaml`, `references/*.md`, and `scripts/native-asset-review.mjs`) under `~/.claude/skills/` (or `%USERPROFILE%\.claude\skills\`). It does not automatically grant permission to read or create `.kdna` assets.

## 2. Install or Verify the Official KDNA CLI

Requires **Node.js >= 22**. Choose either the npm package (`@aikdna/kdna-cli@0.47.11`) or the checkout's offline vendored graph (`CLI 0.47.11 for MCP 0.9.3`):

```sh
# Option A — Run or install from npm (add --registry=https://registry.npmmirror.com only on CN timeout)
npx -y @aikdna/kdna-cli@0.47.11 --help
# or install globally:
npm install -g @aikdna/kdna-cli@0.47.11

# Option B — Offline verified read-only graph inside this kdna-skills checkout (CLI 0.47.11 for MCP 0.9.3)
bash install-cli.sh
```

## 3. Direct CLI Workflow (Recommended Default)

When Claude Code has Bash tool access, use `@aikdna/kdna-cli@0.47.11` directly for the exact file the user selected:

### Reading a `.kdna` Asset (`kdna-loader`)

```sh
kdna inspect /absolute/selected.kdna --format human
kdna validate /absolute/selected.kdna --system --format human
kdna read /absolute/selected.kdna --mode overview --budget-strategy degrade --allow-read --format human
kdna read /absolute/selected.kdna --mode catalog --allow-read --format human
kdna read /absolute/selected.kdna --mode exact_selection --judgment-id <id-1>,<id-2> --allow-read --format human
kdna read /absolute/selected.kdna --all --allow-read --format human   # small <= 25-judgment & <= 32 KiB taste files
kdna read /absolute/selected.kdna --expand-target example:<id> --allow-read --format human
```

- Use `--mode overview` for whole-asset/meta questions, `--all` for small files (`<= 25` judgments and `<= 32 KiB`), or read `catalog` first and select only the 1–5 judgment IDs relevant to the current task (`0` is valid when none apply).
- Pass `--format human` or `--compact` (with `--budget-strategy degrade` under tight context budgets) on multi-judgment works (such as the *AIKDNA Whitepaper* `2.2.1`) so output stays compact while preserving full `scope`, `boundaries`, conditional `exceptions`, `misuse`, and `closure`.
- On Windows PowerShell, use `npx.cmd -y @aikdna/kdna-cli@0.47.11 ...` (and `$env:KDNA_PASS = "..."` outside chat for `--password-env KDNA_PASS`).
- For password-protected `0.6.0` assets, pass `--password-keychain <service[:account]>`, `--password-cmd <cmd>`, `--password-env <VAR>` (user exports outside chat), `--password-prompt` (interactive TTY), `--password-file /path/to/0600-passphrase.txt`, or `--password-fd <n>` (`n >= 3`) — never pass a password in `argv` or chat, and never use `/dev/stdin` with `--session`.

### Co-Creating, Revising, and Protecting a `.kdna` Asset (`kdna-creator`)

```sh
kdna init --mode interview --output draft.json
kdna validate-input draft.json --format human
kdna create --draft draft.json --output first.kdna --allow-create
kdna review first.kdna --allow-read
kdna diff first.kdna revised.kdna --format human
# Interactive hidden TTY prompt (or --password-env KDNA_PASS in Agent shells; outer manifest stays plaintext):
kdna protect first.kdna --output locked.kdna --password-prompt
```

- Follow [`kdna-creator/SKILL.md`](../../kdna-creator/SKILL.md), [`co-creation-craft.md`](../../kdna-creator/references/co-creation-craft.md), [`draft-schema-and-methods.md`](../../kdna-creator/references/draft-schema-and-methods.md), [`authoring-and-protection.md`](../../kdna-creator/references/authoring-and-protection.md), and [`native-asset-authoring.md`](../../kdna-creator/references/native-asset-authoring.md).
- Keep `draft.json` as the sole canonical source for revisions (edit `draft.json` → `create --draft` → `kdna diff`), and retain plaintext `draft.json` + `.kdna` privately alongside any `kdna protect` output.

## 4. Optional Operator-Bound MCP Server Configuration

When you prefer an operator-bound stdio MCP session scoped to one local `.kdna` file (`bash install-cli.sh` must be run first so `mcp-server/node_modules` is populated), configure this portable process command vector outside model-controlled tool parameters:

```json
{
  "command": "/absolute/path/to/node",
  "args": ["/absolute/installed/mcp-server/bin/kdna-mcp.mjs", "--asset", "/absolute/selected.kdna", "--allow-read"]
}
```

### Claude Code MCP Configuration (`.mcp.json` or `claude mcp add`)

Add the `kdna` server to a project-scoped `.mcp.json` (for password-protected `.kdna` assets, pass `--password-keychain <service[:account]>`, `--password-cmd <cmd>`, `--password-file /absolute/path/to/0600-passphrase.txt`, or `--password-fd <n>` in `args` — never `--password-file /dev/stdin`):

```json
{
  "mcpServers": {
    "kdna": {
      "command": "/absolute/path/to/node",
      "args": [
        "/absolute/installed/mcp-server/bin/kdna-mcp.mjs",
        "--asset",
        "/absolute/selected.kdna",
        "--allow-read"
      ]
    }
  }
}
```

Or register via the Claude Code CLI:

```sh
claude mcp add kdna -- /absolute/path/to/node /absolute/installed/mcp-server/bin/kdna-mcp.mjs --asset /absolute/selected.kdna --allow-read
```

Windows `.mcp.json` (using `npx.cmd` or `C:\\Program Files\\nodejs\\node.exe` and JSON-escaped `C:\\...` paths):

```json
{
  "mcpServers": {
    "kdna": {
      "command": "npx.cmd",
      "args": [
        "-y",
        "@aikdna/kdna-mcp-server@0.9.3",
        "--asset",
        "C:\\Users\\<you>\\Documents\\selected.kdna",
        "--allow-read"
      ]
    }
  }
}
```

### MCP Boundaries and Presentation Modes

No model-supplied path or initialize approval can create a binding. Do not let the model rewrite launch arguments or automatically pick files. Read `kdna.catalog` once, then request the task's required `judgment_ids` together in one `kdna.read` with an explicit budget. Expand only using an actual issued handle when the task needs that detail. `kdna.inspect` is technical only. `kdna.cancel` ends further use and closes the binding; switching assets requires a new operator-controlled launch, while atomic replacements of an already-bound `--asset` via `kdna activate` hot-refresh safely via `kdna.reload` / `resources/subscribe` (`notifications/resources/updated`) and invalidate prior-generation handles.

`@aikdna/kdna-mcp-server@0.9.3` advertises read-only MCP `resources` (`kdna://asset/<asset_id>/overview`, `kdna://asset/<asset_id>/catalog`), read-only `kdna.diff`, `kdna.reload`, non-destructive `kdna.propose` (`auto_apply_allowed: false`; writes `.proposal.json` only when `--proposal-out-dir` was explicitly configured at startup), and the default 1-sentence `Reality > File` precedence notice on model-facing read views.

When `presentation` is omitted, `kdna.read` returns the `compact` view (`kdna.read.compact/1.2.0`, preserving `Reality > File`, boundaries, conditional exceptions, conflict brakes, and expansion handles; supports bounded `all: true` for `<= 25` judgments and `<= 32 KiB`, failing closed with `KDNA_READ_ALL_TOO_LARGE` when exceeded; pass `presentation: "body"`, `"full"`, or `"raw"` to opt out), while `kdna.catalog` and `kdna.expand` return the installed Read package's `body` view (authored content plus one fingerprint, supporting optional `budget_strategy: "degrade"`); for whole-asset/meta questions use `kdna.catalog` (`view: "overview"`), `kdna.overview`, or `kdna.overview_all`; when Read cannot project, the default is the complete official envelope, and an explicit `presentation: "compact"`/`"body"` is refused. Explicit `presentation: "task"` requires `view_budget_bytes` in addition to the unchanged official `budget_bytes`; full and body reject the view budget. Task mode supplies the adapter's `kdna.mcp.task-presentation/0.1.0` representation: read all canonical content, states, `verification_summary` and external `content_aliases`; do not treat alias placeholders as missing author content. Expand accepts exactly one of `handle`, `handle_ref`, `handle_id`, or `expand_target` (with optional `asset_id` and `artifact_digest`). `kdna.audit` accepts only `audit_ref` and `budget_bytes` to retrieve one exact past full result; it adds no read permission or fresh verification. References are bound to the same live process/snapshot/asset/tuple/Host epoch and expire within 60 seconds, no later than the original expiry for short handles. See [presentation and capacity details](../../mcp-server/README.md#optional-task-presentation-and-exact-audit). Interactive model-turn delivery and semantic adoption on Claude Code remain unverified in [`docs/agent-support-matrix.json`](../../docs/agent-support-matrix.json).

## 5. Cross-Platform Lifecycle Hooks & `kdna.lock` (Zero-Bash)

Use [`scripts/kdna-agent-hook.mjs`](../../scripts/kdna-agent-hook.mjs) (pure Node.js `>= 22`, zero bash; works on macOS, Linux, and Windows) with a project-level `kdna.lock` manifest (`kdna.lock/1.0.0` or multi-layer `kdna.lock/1.1.0` with `layers[]`, `hard_floor`, and optional `evidence_binding` for `kdna.evidence-receipt/0.1`) to verify locked `.kdna` digests on session start, emit conflict-brake reminders before high-risk Bash commands or direct edits to `kdna.lock`/`*.kdna`, verify fresh git-HEAD evidence receipts, and summarize pending `.proposal.json` files on stop:

```json
{
  "schema": "kdna.lock/1.1.0",
  "layers": [
    {
      "role": "org-floor",
      "asset_id": "asset:team-standards",
      "asset_version": "1.0.0",
      "file": "./team-standards.kdna",
      "artifact_digest": "sha256:<64-hex>",
      "hard_floor": true
    }
  ],
  "proposal_dir": ".kdna-proposals"
}
```

Merge [`hooks.json`](./hooks.json) into `.claude/settings.json` (or `.claude/settings.local.json`; replace the script path with `C:\\...\\scripts\\kdna-agent-hook.mjs` on Windows):

```json
{
  "hooks": {
    "SessionStart": [
      { "hooks": [{ "type": "command", "command": "node /absolute/installed/kdna-skills/scripts/kdna-agent-hook.mjs session-start" }] }
    ],
    "PreToolUse": [
      { "matcher": "Bash|Write|Edit", "hooks": [{ "type": "command", "command": "node /absolute/installed/kdna-skills/scripts/kdna-agent-hook.mjs pre-tool-use" }] }
    ],
    "Stop": [
      { "hooks": [{ "type": "command", "command": "node /absolute/installed/kdna-skills/scripts/kdna-agent-hook.mjs stop" }] }
    ]
  }
}
```

Hooks are deterministic Class 1 local checks (`action_authorized: false`); external Claude Code desktop hook execution remains unverified in [`docs/agent-support-matrix.json`](../../docs/agent-support-matrix.json).

**Default warn-only behavior (zero blocking on non-KDNA repos).** The shipped [`hooks.json`](./hooks.json) omits `--strict`, so every event exits `0`: repositories without `kdna.lock` are never blocked on `Bash` (`git push`), `Write`, or `Edit`, and lock/evidence warnings emit structured `additionalContext` without aborting the tool call.

**Opt-in `--strict` fail-closed mode.** Inside a KDNA-locked repository where you explicitly want fail-closed blocking, append `--strict` to `session-start` and/or `pre-tool-use` in `.claude/settings.json` (or `.claude/settings.local.json`). Under `--strict`, a high-risk command (`git push`, recursive force delete, destructive SQL, package publish, cloud deploy, production migration/delete) or direct `Write|Edit` targeting `kdna.lock` / `*.kdna` exits `2` when the project baseline or required `kdna.evidence-receipt/0.1` cannot be verified:

| Condition | `pre-tool-use --strict` status | Exit (`--strict`) | Exit (default) |
| --- | --- | --- | --- |
| valid `kdna.lock` and matching digests (plus fresh evidence if configured) | `high_risk_reminder` (reminder only) | `0` | `0` |
| non-high-risk command or normal file `Write`/`Edit` | `ok` | `0` | `0` |
| no `kdna.lock` in `--cwd` | `missing_asset` | `2` | `0` |
| invalid/unreadable/symlinked/mixed-schema `kdna.lock` | `lock_invalid` (`KDNA_LOCK_INVALID_SCHEMA` / `KDNA_LOCK_INVALID`) | `2` | `0` |
| `kdna.lock` entry without `artifact_digest`/`sha256` | `lock_invalid` (`KDNA_LOCK_MISSING_DIGEST`) | `2` | `0` |
| locked `.kdna` bytes missing/unreadable/symlinked | `missing_asset` (`KDNA_LOCK_SYMLINK_REFUSED` on symlink) | `2` | `0` |
| locked `.kdna` digest mismatch | `digest_mismatch` (`KDNA_LOCK_DIGEST_MISMATCH`) | `2` | `0` |
| stale/dirty/unmatched `kdna.evidence-receipt/0.1` | `evidence_stale_head` (`KDNA_EVIDENCE_STALE_HEAD`) | `2` | `0` |

Without `--strict`, every condition above still emits structured warnings/status but always exits `0`; `high_risk_reminder` never blocks by itself. Use `--lock <path>` to point at a lock outside `--cwd`. Other Host guides likewise default to reminder-only invocation; append `--strict` only in KDNA-locked repos where the Host's hook runner honors exit code `2`.
