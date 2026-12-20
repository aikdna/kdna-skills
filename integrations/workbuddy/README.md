# KDNA with WorkBuddy（桌面端通用 Agent）

Runtime coordinates: `@aikdna/kdna-mcp-server@0.9.3` / `@aikdna/kdna-cli@0.47.11` / Core `0.37.17` / Read `0.13.11` (contract `kdna.read/0.7.0-candidate`). WorkBuddy Desktop (`5.12.3`) is a GUI-only Electron runtime with no headless CLI MCP verifier; standalone stdio vectors and CLI `0.47.8` were verified locally on 2026-12-15 while interactive GUI sessions remain unverified in [`docs/agent-support-matrix.json`](../../docs/agent-support-matrix.json).

WorkBuddy（腾讯桌面端 Agent）原生支持 **Agent Skills** 与 **stdio MCP**。用户级配置位于 `~/.workbuddy/`（macOS / Linux）或 `%USERPROFILE%\.workbuddy\`（Windows），项目级配置位于 `<项目目录>\.workbuddy\`。

## 1. Install Both KDNA Skills (`kdna-loader` + `kdna-creator`)

From a `kdna-skills` checkout, install both Skills (`kdna-loader/` with `references/`, plus `kdna-creator/` with `SKILL.md`, `agents/openai.yaml`, `references/*.md`, and `scripts/native-asset-review.mjs`) into WorkBuddy:

- **macOS / Linux (`bash`)**:
  ```sh
  bash install.sh --workbuddy
  # or zero-bash Node.js installer:
  node scripts/install-cross-platform.mjs --workbuddy
  ```
- **Windows (PowerShell)**:
  ```powershell
  .\install.ps1 -WorkBuddy
  # or zero-bash Node.js installer:
  node scripts/install-cross-platform.mjs --workbuddy
  ```

- 目标路径：`~/.workbuddy/skills/`（macOS / Linux）或 `%USERPROFILE%\.workbuddy\skills\`（Windows 10/11）。项目级共享可传 `--dir .workbuddy/skills`（PowerShell：`-Dir .\.workbuddy\skills`）。
- Pass `--only loader` / `-Only loader` or `--only creator` / `-Only creator` to install a single Skill; pass `--upgrade` / `-Upgrade` when updating existing checkouts.
- Skill placement never activates MCP or automatically grants permission to read or create `.kdna` assets.

## 2. Install or Verify the Official KDNA CLI

Requires **Node.js >= 22**. Choose either the npm package (`@aikdna/kdna-cli@0.47.11`) or the checkout's offline vendored graph (`CLI 0.47.11 for MCP 0.9.3`):

```sh
# Option A — macOS / Linux npm (add --registry=https://registry.npmmirror.com only on CN timeout)
npx -y @aikdna/kdna-cli@0.47.11 --help
# or install globally:
npm install -g @aikdna/kdna-cli@0.47.11

# Option B — Offline verified read-only graph inside this kdna-skills checkout (CLI 0.47.11 for MCP 0.9.3)
bash install-cli.sh
```

Windows PowerShell（若直连 npm 超时可追加 `--registry=https://registry.npmmirror.com`）：

```powershell
npx.cmd -y @aikdna/kdna-cli@0.47.11 --help
# 全局安装：
npm install -g @aikdna/kdna-cli@0.47.11
# 或在本仓库 mcp-server\ 内离线安装已校验依赖图：
npm --prefix mcp-server ci --offline --ignore-scripts --omit=optional --no-audit --no-fund
```

## 3. Direct CLI Workflow (Recommended Default)

When WorkBuddy has terminal access, use `@aikdna/kdna-cli@0.47.11` directly for the exact file the user selected:

### Reading a `.kdna` Asset (`kdna-loader`)

macOS / Linux:

```sh
kdna inspect /absolute/selected.kdna --format human
kdna validate /absolute/selected.kdna --system --format human
kdna read /absolute/selected.kdna --mode overview --budget-strategy degrade --allow-read --format human
kdna read /absolute/selected.kdna --mode catalog --allow-read --format human
kdna read /absolute/selected.kdna --mode exact_selection --judgment-id <id-1>,<id-2> --allow-read --format human
kdna read /absolute/selected.kdna --all --allow-read --format human   # small <= 25-judgment & <= 32 KiB taste files
kdna read /absolute/selected.kdna --expand-target example:<id> --allow-read --format human
```

Windows PowerShell（使用 `npx.cmd` 或全局 `kdna`）：

```powershell
npx.cmd -y @aikdna/kdna-cli@0.47.11 read "C:\Users\<you>\Documents\selected.kdna" --mode overview --budget-strategy degrade --allow-read --format human
npx.cmd -y @aikdna/kdna-cli@0.47.11 read "C:\Users\<you>\Documents\selected.kdna" --mode catalog --allow-read --format human
npx.cmd -y @aikdna/kdna-cli@0.47.11 read "C:\Users\<you>\Documents\selected.kdna" --mode exact_selection --judgment-id <id-1>,<id-2> --allow-read --format human
npx.cmd -y @aikdna/kdna-cli@0.47.11 read "C:\Users\<you>\Documents\selected.kdna" --all --allow-read --format human
```

- Use `--mode overview` for whole-asset/meta questions, `--all` for small files (`<= 25` judgments and `<= 32 KiB`), or read `catalog` first and select only the 1–5 judgment IDs relevant to the current task (`0` is valid when none apply).
- Pass `--format human` or `--compact` (with `--budget-strategy degrade` under tight context budgets) on multi-judgment works (such as *AIKDNA Whitepaper* `2.2.1`) so output stays compact while preserving full `scope`, `boundaries`, conditional `exceptions`, `misuse`, and `closure`.
- For password-protected `0.6.0` assets, pass `--password-keychain <service[:account]>`, `--password-cmd <cmd>`, `--password-env <VAR>` (PowerShell: `$env:KDNA_PASS = ...`; POSIX: `export KDNA_PASS=...` outside chat), `--password-prompt`, `--password-file <0600-path>`, or `--password-fd <n>` (`n >= 3`) — never pass a password in `argv` or chat, and never use `/dev/stdin` with `--session`.

### Co-Creating, Revising, and Protecting a `.kdna` Asset (`kdna-creator`)

```sh
kdna init --mode interview --output draft.json
kdna validate-input draft.json --format human
kdna create --draft draft.json --output first.kdna --allow-create
kdna review first.kdna --allow-read
kdna diff first.kdna revised.kdna --format human
kdna protect first.kdna --output locked.kdna --password-prompt
```

- Follow [`kdna-creator/SKILL.md`](../../kdna-creator/SKILL.md) and [`kdna-creator/references/`](../../kdna-creator/references/co-creation-craft.md).

## 4. Optional Operator-Bound MCP Server Configuration

When you prefer an operator-bound stdio MCP session scoped to explicit local `.kdna` file(s), configure this portable process command vector outside model-controlled tool parameters:

```json
{
  "command": "/absolute/path/to/node",
  "args": ["/absolute/installed/mcp-server/bin/kdna-mcp.mjs", "--asset", "/absolute/selected.kdna", "--allow-read"]
}
```

### WorkBuddy MCP Configuration (`~/.workbuddy/mcp.json` / `%USERPROFILE%\.workbuddy\mcp.json`)

> **Important filename note**: WorkBuddy reads **`mcp.json`** (not `.mcp.json`). Use **插件 → MCP 服务器 → 配置 MCP** in the WorkBuddy desktop UI, or edit `~/.workbuddy/mcp.json` (project-level: `<project>/.workbuddy/mcp.json`) directly. For password-protected `0.6.0` `.kdna` assets, pass `--password-keychain <service[:account]>`, `--password-cmd <cmd>`, `--password-file <0600-path>`, or `--password-fd <n>` (`--asset-password-*` per file on multi-asset launches) in `args` — never `--password-file /dev/stdin`.

- **Windows (`%USERPROFILE%\.workbuddy\mcp.json`, template: [`mcp.windows.json`](./mcp.windows.json))**:
  Note Windows JSON requires escaped backslashes (`C:\\...`) and `npx.cmd` (or `C:\\Program Files\\nodejs\\node.exe` for offline checkout):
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
- **macOS / Linux (`~/.workbuddy/mcp.json`, template: [`mcp.macos-linux.json`](./mcp.macos-linux.json))**:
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
- **Safe CLI merge helper** (preserves all existing `mcpServers` entries in `mcp.json`):
  ```sh
  node scripts/install-cross-platform.mjs --workbuddy \
    --write-mcp-config ~/.workbuddy/mcp.json \
    --asset /absolute/selected.kdna --allow-read
  ```

### MCP Boundaries and Presentation Modes

No model-supplied path or initialize approval can create a binding. Do not let the model rewrite launch arguments or automatically pick files. Overlapping parallel calls queue safely per bound asset session with per-request isolation. Read `kdna.catalog` once, then request the task's required `judgment_ids` together in one `kdna.read` with an explicit budget. Expand only using an actual issued handle when the task needs that detail. `kdna.inspect` is technical only. `kdna.cancel` ends further use and closes the binding; switching assets requires a new operator-controlled launch, while atomic replacements of an already-bound `--asset` via `kdna activate` hot-refresh safely via `kdna.reload` / `resources/subscribe` (`notifications/resources/updated`) and invalidate prior-generation handles.

`@aikdna/kdna-mcp-server@0.9.3` advertises read-only MCP `resources` (`kdna://asset/<asset_id>/overview`, `kdna://asset/<asset_id>/catalog`), read-only `kdna.diff`, `kdna.reload`, non-destructive `kdna.propose` (`auto_apply_allowed: false`; writes `.proposal.json` only when `--proposal-out-dir` was explicitly configured at startup), and the default 1-sentence `Reality > File` precedence notice on model-facing read views.

When `presentation` is omitted, `kdna.read` returns the `compact` view (`kdna.read.compact/1.2.0`, preserving `Reality > File`, boundaries, conditional exceptions, conflict brakes, and expansion handles; supports bounded `all: true` for `<= 25` judgments and `<= 32 KiB`, failing closed with `KDNA_READ_ALL_TOO_LARGE` when exceeded; pass `presentation: "body"`, `"full"`, or `"raw"` to opt out), while `kdna.catalog` and `kdna.expand` return the installed Read package's `body` view (authored content plus one fingerprint, supporting optional `budget_strategy: "degrade"`); for whole-asset/meta questions use `kdna.catalog` (`view: "overview"`), `kdna.overview`, or `kdna.overview_all`; when Read cannot project, the default is the complete official envelope, and an explicit `presentation: "compact"`/`"body"` is refused. Explicit `presentation: "task"` requires `view_budget_bytes` in addition to the unchanged official `budget_bytes`; full and body reject the view budget. Task mode supplies the adapter's `kdna.mcp.task-presentation/0.1.0` representation: read all canonical content, states, `verification_summary` and external `content_aliases`; do not treat alias placeholders as missing author content. Expand accepts exactly one of `handle`, `handle_ref`, `handle_id`, or `expand_target` (with optional `asset_id` and `artifact_digest`). `kdna.audit` accepts only `audit_ref` and `budget_bytes` to retrieve one exact past full result; it adds no read permission or fresh verification. References are bound to the same live process/snapshot/asset/tuple/Host epoch and expire within 60 seconds, no later than the original expiry for short handles. See [presentation and capacity details](../../mcp-server/README.md#optional-task-presentation-and-exact-audit). Interactive WorkBuddy Desktop GUI MCP startup and model turns remain unverified in [`docs/agent-support-matrix.json`](../../docs/agent-support-matrix.json).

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

Run `session-start`, `pre-tool-use`, and `stop` checks directly from WorkBuddy tasks or Windows/macOS/Linux project automation:

```sh
node /absolute/installed/kdna-skills/scripts/kdna-agent-hook.mjs session-start --cwd .
node /absolute/installed/kdna-skills/scripts/kdna-agent-hook.mjs pre-tool-use --cwd . --tool Bash --command "git push"
node /absolute/installed/kdna-skills/scripts/kdna-agent-hook.mjs stop --cwd .
```

Hooks emit structured `additionalContext` / `systemMessage` reminders only (`action_authorized: false`); external WorkBuddy desktop hook execution remains unassessed in [`docs/agent-support-matrix.json`](../../docs/agent-support-matrix.json).

`pre-tool-use --strict` additionally refuses high-risk commands with exit `2` when `kdna.lock` is absent, invalid, omits `artifact_digest`/`sha256` (`lock_invalid`), or reports missing/digest-mismatched asset bytes; the reminder-only invocation above never blocks. Append `--strict` only where this Host's hook runner honors exit code `2`.
