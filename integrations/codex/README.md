# KDNA with Codex

Runtime coordinates: `@aikdna/kdna-mcp-server@0.9.3` / `@aikdna/kdna-cli@0.47.11` / Core `0.37.17` / Read `0.13.11` (contract `kdna.read/0.7.0-candidate`). Separate **Codex CLI 0.154.0** model turns
have used full and task presentations to read a synthetic native public asset
and apply its judgments. For Agent-led setup and authoring, see the
[getting-started guide](../../docs/GETTING_STARTED.md).

## 1. Install Both KDNA Skills (`kdna-loader` + `kdna-creator`)

From a `kdna-skills` checkout, install both Skills into Codex (`~/.codex/skills/` on macOS/Linux; `%USERPROFILE%\.codex\skills\` on Windows):

```sh
# macOS / Linux:
bash install.sh --codex
# Cross-platform zero-bash Node.js (macOS / Linux / Windows):
node scripts/install-cross-platform.mjs --codex
```

```powershell
# Windows PowerShell (add `powershell -ExecutionPolicy Bypass -File` on default Restricted setups):
.\install.ps1 -Codex
```

- Pass `--only loader` (`-Only loader`) or `--only creator` (`-Only creator`) to install a single Skill.
- Pass `--upgrade` (`-Upgrade`) or `--force` (`-Force`) when updating an existing checkout.
- Skill placement places `kdna-loader/` (`SKILL.md`, `references/cli-and-mcp-workflows.md`, `references/multi-asset-and-epistemic-rules.md`) and `kdna-creator/` (`SKILL.md`, `agents/openai.yaml`, `references/*.md`, and `scripts/native-asset-review.mjs`) under `~/.codex/skills/` (or `%USERPROFILE%\.codex\skills\`). It does not automatically grant permission to read or create `.kdna` assets.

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

When Codex has shell tool access, use `@aikdna/kdna-cli@0.47.11` directly for the exact file the user selected:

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

### Codex MCP Configuration (`~/.codex/config.toml` or `.codex/config.toml`)

Codex accepts stdio servers in `~/.codex/config.toml` or a project's `.codex/config.toml` (for password-protected `.kdna` assets, pass `"--password-keychain", "kdna:my-asset"`, `"--password-cmd", "<cmd>"`, `"--password-file", "/abs/path/0600-passphrase.txt"`, or `"--password-fd", "<n>"` in `args` — never `--password-file /dev/stdin`):

```toml
[mcp_servers.kdna]
command = "<absolute path to the node you used to install>"
args = ["/abs/path/mcp-server/bin/kdna-mcp.mjs", "--asset", "/abs/path/selected.kdna", "--allow-read"]
```

Windows (`%USERPROFILE%\.codex\config.toml`, using `npx.cmd` or `C:\\Program Files\\nodejs\\node.exe` and escaped `C:\\...` paths):

```toml
[mcp_servers.kdna]
command = "npx.cmd"
args = ["-y", "@aikdna/kdna-mcp-server@0.9.3", "--asset", "C:\\Users\\<you>\\Documents\\selected.kdna", "--allow-read"]
```

`--asset` must be an absolute canonical path. Repeat it at startup for a finite allowlist. To read a file outside that allowlist or a revised file, start a new operator-authorized process.

### MCP Boundaries and Presentation Modes

No model-supplied path or initialize approval can create a binding. Do not let the model rewrite launch arguments or automatically pick files. Read `kdna.catalog` once, then request the task's required `judgment_ids` together in one `kdna.read` with an explicit budget. Expand only using an actual issued handle when the task needs that detail. `kdna.inspect` is technical only. `kdna.cancel` ends further use and closes the binding; switching assets requires a new operator-controlled launch, while atomic replacements of an already-bound `--asset` via `kdna activate` hot-refresh safely via `kdna.reload` / `resources/subscribe` (`notifications/resources/updated`) and invalidate prior-generation handles.

`@aikdna/kdna-mcp-server@0.9.3` advertises read-only MCP `resources` (`kdna://asset/<asset_id>/overview`, `kdna://asset/<asset_id>/catalog`), read-only `kdna.diff`, `kdna.reload`, non-destructive `kdna.propose` (`auto_apply_allowed: false`; writes `.proposal.json` only when `--proposal-out-dir` was explicitly configured at startup), and the default 1-sentence `Reality > File` precedence notice on model-facing read views.

When `presentation` is omitted, `kdna.read` returns the `compact` view (`kdna.read.compact/1.2.0`, preserving `Reality > File`, boundaries, conditional exceptions, conflict brakes, and expansion handles; supports bounded `all: true` for `<= 25` judgments and `<= 32 KiB`, failing closed with `KDNA_READ_ALL_TOO_LARGE` when exceeded; pass `presentation: "body"`, `"full"`, or `"raw"` to opt out), while `kdna.catalog` and `kdna.expand` return the installed Read package's `body` view (authored content plus one fingerprint, supporting optional `budget_strategy: "degrade"`); for whole-asset/meta questions use `kdna.catalog` (`view: "overview"`), `kdna.overview`, or `kdna.overview_all`; when Read cannot project, the default is the complete official envelope, and an explicit `presentation: "compact"`/`"body"` is refused. Explicit `presentation: "task"` requires `view_budget_bytes` in addition to the unchanged official `budget_bytes`; full and body reject the view budget. Task mode supplies the adapter's `kdna.mcp.task-presentation/0.1.0` representation: read all canonical content, states, `verification_summary` and external `content_aliases`; do not treat alias placeholders as missing author content. Expand accepts exactly one of `handle`, `handle_ref`, `handle_id`, or `expand_target` (with optional `asset_id` and `artifact_digest`). `kdna.audit` accepts only `audit_ref` and `budget_bytes` to retrieve one exact past full result; it adds no read permission or fresh verification. References are bound to the same live process/snapshot/asset/tuple/Host epoch and expire within 60 seconds, no later than the original expiry for short handles. See [presentation and capacity details](../../mcp-server/README.md#optional-task-presentation-and-exact-audit).

## 5. Cross-Platform Lifecycle Hooks & `kdna.lock` (Zero-Bash)

Use [`scripts/kdna-agent-hook.mjs`](../../scripts/kdna-agent-hook.mjs) (pure Node.js `>= 22`, zero bash; works on macOS, Linux, and Windows) with a project-level `kdna.lock` manifest:

```json
{
  "schema": "kdna.lock/1.0.0",
  "asset_id": "asset:team-standards",
  "asset_version": "1.0.0",
  "file": "./team-standards.kdna",
  "artifact_digest": "sha256:<64-hex>",
  "proposal_dir": ".kdna-proposals"
}
```

Run from Codex harness wrappers, [`hooks-recipe.json`](./hooks-recipe.json), or CI/local pre-flight checks (macOS/Linux/Windows; supports `kdna.lock/1.0.0`, `kdna.lock/1.1.0`, and `verify-evidence` for `kdna.evidence-receipt/0.1`):

```sh
node /absolute/installed/kdna-skills/scripts/kdna-agent-hook.mjs session-start --cwd .
node /absolute/installed/kdna-skills/scripts/kdna-agent-hook.mjs pre-tool-use --cwd . --tool Bash --command "git push"
node /absolute/installed/kdna-skills/scripts/kdna-agent-hook.mjs verify-evidence --cwd .
node /absolute/installed/kdna-skills/scripts/kdna-agent-hook.mjs stop --cwd .
```

Hooks emit structured `additionalContext` / `systemMessage` reminders only (`action_authorized: false`); external Codex Desktop/IDE hook execution remains unassessed in [`docs/agent-support-matrix.json`](../../docs/agent-support-matrix.json).

`pre-tool-use --strict` additionally refuses high-risk commands with exit `2` when `kdna.lock` is absent, invalid, omits `artifact_digest`/`sha256` (`lock_invalid`), or reports missing/digest-mismatched asset bytes; the reminder-only invocation above never blocks. Append `--strict` only where this Host's hook runner honors exit code `2`.

## Observed Codex CLI Cases

### Observed Full-Presentation Case

On 2026-10-11, a Codex CLI 0.154.0 model turn used a verified offline installation of this companion graph with temporary command-line overrides. The model called `kdna.binding-status`, `kdna.catalog`, `kdna.read` twice, and `kdna.cancel`. Both reads were ready from the same catalog snapshot, applied the judgment while retaining uncertainty and action limits, and closed the binding cleanly. See [`docs/agent-support-matrix.json`](../../docs/agent-support-matrix.json) for exact scope.

### Observed Task-Presentation Case

In a separate turn on 2026-10-11, Codex CLI 0.154.0 called `kdna.binding-status`, task-mode `kdna.catalog`, one batched task-mode `kdna.read` (selecting all three required judgments in one call), and `kdna.cancel`. The answer applied the judgments while retaining scope, undeclared method, claimed-unverified confirmation, and action limits. Named-model `kdna.audit` and `kdna.expand` calls were not exercised in that bounded turn.

### Deliberately Truncated Host Display

In a separate turn with a deliberately constrained Host display budget, the MCP catalog event was truncated by the Host display and the model cancelled the binding and stopped without inventing judgment content.
