# KDNA with Your Agent (`kdna-skills`)

English | [简体中文](./README.zh.md) · [Website](https://aikdna.com) · [Case Studies & Benchmarks](https://aikdna.com/en/explore/systems) · [KDNA Reader (macOS)](https://aikdna.com/en/downloads) · [Integration Guide](https://aikdna.com/en/docs/integrations)

**Agent Skills (`kdna-creator`, `kdna-loader`) and local MCP server for co-creating, reading, and evolving `.kdna` judgment works.**

When you work with Claude Code, Codex, Cursor, OpenCode, Copilot, Antigravity, or WorkBuddy, these skills help your agent turn your real choices, taste, lived experience, writings, or reference corpora into structured `.kdna` judgment works, protect sensitive files locally with a passphrase, and read only the judgments relevant to a task with their premises, conditional exceptions, and stop-boundaries intact.

Every workflow here is **permanently account-free** and runs locally on **Node.js `>=22`** (`@aikdna/kdna-cli@0.47.7` · `@aikdna/kdna-mcp-server@0.8.11`).

---

## Zero-Clone Quickstart (Start in 10 Seconds)

You do **not** need to clone this repository just to create or use a `.kdna` work. Point any tool-capable Agent (Node.js `>=22`) directly at `@aikdna/kdna-cli@0.47.7` and the live entry guides:

- **Create a `.kdna` work (`create.md`)**: Give your Agent [`https://aikdna.com/create.md`](https://aikdna.com/create.md) (Mainland China mirror: [`https://aikdna.cn/create.md`](https://aikdna.cn/create.md)) and ask it to distill your real choices, revisions, writings, or reference materials using `npx -y @aikdna/kdna-cli@0.47.7`.
- **Use a received `.kdna` work (`use.md`)**: Give your Agent [`https://aikdna.com/use.md`](https://aikdna.com/use.md) (Mainland China mirror: [`https://aikdna.cn/use.md`](https://aikdna.cn/use.md)) alongside any `.kdna` file path.
- **Direct CLI one-liner**:
  ```sh
  npx -y @aikdna/kdna-cli@0.47.7 --help
  # Or install globally:
  npm install -g @aikdna/kdna-cli@0.47.7
  # Mainland China timeout fallback only:
  npx --registry=https://registry.npmmirror.com -y @aikdna/kdna-cli@0.47.7 --help
  ```

---

## Optional Persistent Skills Install (`kdna-creator` + `kdna-loader`)

Install both Skills locally when you want persistent Host skill discovery, multi-file corpus staging, and single-source revision workflows without fetching remote URLs each time:

```sh
git clone https://github.com/aikdna/kdna-skills && cd kdna-skills
# macOS / Linux (bash):
bash install.sh --claude      # or: --codex | --cursor | --opencode | --copilot | --antigravity | --workbuddy | --dir <skills-root>
# Cross-platform zero-bash Node.js installer (0.9.0 source candidate — Windows path logic tested via simulation pending real Windows OS verification):
node scripts/install-cross-platform.mjs --workbuddy --mcp-config
# Optional: offline vendored read-only graph for local MCP server (0.9.0 candidate — vendored CLI 0.47.8; published npm baseline 0.8.11):
bash install-cli.sh
```

```powershell
# Windows 10/11 (PowerShell; 0.9.0 source candidate — prefix `powershell -ExecutionPolicy Bypass -File` on default Restricted setups; writes @aikdna/kdna-mcp-server@0.8.11 npx.cmd config unless local mcp-server/node_modules is present):
.\install.ps1 -WorkBuddy -McpConfig   # or: -Claude | -Codex | -Cursor | -OpenCode | -Copilot | -Antigravity | -Dir <skills-root>
```

| Agent Host | Install Command (`install.sh` / `install.ps1` / `scripts/install-cross-platform.mjs`) |
| --- | --- |
| Claude Code | `bash install.sh --claude` / `.\install.ps1 -Claude` (`~/.claude/skills/`) |
| Codex | `bash install.sh --codex` / `.\install.ps1 -Codex` (`~/.codex/skills/`) |
| Cursor | `bash install.sh --cursor` / `.\install.ps1 -Cursor` (`~/.cursor/skills/`) |
| OpenCode / Copilot | `bash install.sh --opencode` or `--copilot` / `.\install.ps1 -OpenCode` (`~/.agents/skills/`) |
| Antigravity | `bash install.sh --antigravity` / `.\install.ps1 -Antigravity` (`~/.gemini/antigravity/skills/`) |
| WorkBuddy | `bash install.sh --workbuddy` / `.\install.ps1 -WorkBuddy` (`~/.workbuddy/skills/`) |
| Custom directory | `bash install.sh --dir /path/to/skills` / `.\install.ps1 -Dir C:\path\to\skills` |

- The installers place **both** [`kdna-loader`](./kdna-loader/SKILL.md) (plus [`kdna-loader/references/`](./kdna-loader/references/cli-and-mcp-workflows.md) for task-scoped selective reading, `--password-env` unlock, and multi-asset conflict arbitration) and [`kdna-creator`](./kdna-creator/SKILL.md) (3-path craft, large-corpus `.kdna-work/` staging, honest 2-tier verification, single-source `draft.json` revision, offline protection, plus optional advanced `kdna.draft/1` schema & 16-method role references under [`kdna-creator/references/`](./kdna-creator/references/)). Re-running with identical files exits `0`; modified local files exit `2` unless `--force`/`--upgrade` is passed (`--only loader|creator` is also supported).

---

## Starter Prompts (Copy & Paste to Your Agent)

Try these directly in Claude Code, Cursor, Codex, OpenCode, Copilot, Antigravity, or WorkBuddy (requires **Node.js `>=22`**). For human reading on macOS, download **KDNA Reader (macOS Desktop)** at [`aikdna.com/en/downloads`](https://aikdna.com/en/downloads), explore our official bilingual domain exemplars and 192-run clean benchmarks at [`aikdna.com/en/explore/systems`](https://aikdna.com/en/explore/systems) ([Human-Sounding Writing `v1.0.1`](https://aikdna.com/en/explore/human-writing) · [Code Review `v1.0.2`](https://aikdna.com/en/explore/code-review)), or grab the canonical **AIKDNA Whitepaper `v2.1.2`** (*《AIKDNA白皮书》* by Zhang Ling / 张零, `CC BY 4.0`, `40` judgments, `en` & `zh-CN`) directly from [`dl.aikdna.com`](https://dl.aikdna.com/whitepaper/2.1.2/kdna-whitepaper-2.1.2.en.kdna) ([`.sha256`](https://dl.aikdna.com/whitepaper/2.1.2/kdna-whitepaper-2.1.2.en.kdna.sha256); GitHub fallback: [`aikdna/kdna-assets`](https://github.com/aikdna/kdna-assets/releases/tag/kdna-whitepaper-2.1.2)):

1. **Direct-read the official *AIKDNA Whitepaper* `v2.1.2` (zero repo setup):**
   > *"Download `https://dl.aikdna.com/whitepaper/2.1.2/kdna-whitepaper-2.1.2.en.kdna` (verifying its `.sha256`, or from `aikdna/kdna-assets`), run `npx -y @aikdna/kdna-cli@0.47.7 read kdna-whitepaper-2.1.2.en.kdna --mode overview --budget-strategy degrade --format human --allow-read` for a 1-call whole-work overview, or run `--mode catalog --format human --allow-read` and read only the 1–5 relevant judgments for my question via `--mode exact_selection --judgment-id <id1,id2> --format human --allow-read` (never call `--mode whole_asset` expecting judgment prose)."*
2. **Apply any local `.kdna` work to a real task (using `/use.md` or `kdna-loader`):**
   > *"Follow `https://aikdna.com/use.md` (or `kdna-loader`) with `/absolute/path/work.kdna` for this task: `<your task>`. Read `--mode catalog --format human --allow-read` first, select only the 1–5 relevant judgment IDs via `--mode exact_selection --format human` (`0` is valid if none apply), preserve boundaries and conditional exceptions, and tell me which judgments shaped your answer."*
3. **Co-create a new `.kdna` judgment work (zero-clone `/create.md` or installed `kdna-creator`):**
   > *"Follow `https://aikdna.com/create.md` (or `kdna-creator/SKILL.md`) with `npx -y @aikdna/kdna-cli@0.47.7` to help me turn my choices, experience, writings, or authorized reference materials on `<topic>` into a validated `0.6.0` `.kdna` work (show me a layered `Adopt / Revise / Reject` review table and `kdna review` proof sheet before delivering `<folder>/first.kdna`)."*
4. **Compare two versions before adopting an update:**
   > *"Compare `first.kdna` and `revised.kdna` with `npx -y @aikdna/kdna-cli@0.47.7 diff first.kdna revised.kdna --format human`, explain which judgments, boundaries, or exceptions changed, and wait for my confirmation before switching files."*
5. **Turn recent real-world experiences or taste shifts (`preference_shift`) into a reviewable `kdna diff` candidate:**
   > *"Here are two drafts I recently revised by hand (or a recent choice and taste shift I noticed). Do not overwrite `my-work.kdna` in place—extract what changed in my priorities, taste (`preference_shift`), or stop-boundaries, compile a sibling candidate via `npx -y @aikdna/kdna-cli@0.47.7`, run `npx -y @aikdna/kdna-cli@0.47.7 diff my-work.kdna candidate.kdna --format human`, and wait for my confirmation before switching files."*

---

## Optional: Local stdio MCP Server (`@aikdna/kdna-mcp-server@0.8.11` npm · `0.9.0` source candidate in `mcp-server/`)

For MCP-capable clients that prefer structured tool calls over shell execution, [`mcp-server/`](./mcp-server/README.md) (`@aikdna/kdna-mcp-server@0.8.11` published on npm; local `mcp-server/` checkout is the `0.9.0 candidate — unpublished to npm` on vendored CLI `0.47.8` / Core `0.37.17` / Read `0.13.11`, adding `kdna.diff`, `kdna.propose`, `kdna.reload`, FIFO session queue, and MCP `resources` on top of the published `0.8.11` baseline; Official MCP Registry ID `io.github.aikdna/kdna-mcp-server`) reads from an explicit operator-bound file allowlist — exposing `kdna.overview` / `kdna.overview_all`, `kdna.catalog` / `kdna.catalog_all`, `kdna.read`, and `kdna.expand` (`handle_id` and `expand_target` with `artifact_digest` bilingual disambiguation and `budget_strategy: "degrade"`). For multiple protected files, attach each file’s `--asset-password-file` or `--asset-password-fd` immediately after its `--asset`. Host setup and architecture guides live in [`docs/GETTING_STARTED.md`](./docs/GETTING_STARTED.md), [`docs/dual-layer-wiki-and-kdna.md`](./docs/dual-layer-wiki-and-kdna.md), [`docs/host-consumption-and-streaming.md`](./docs/host-consumption-and-streaming.md), and [`integrations/`](./integrations).

[![aikdna/kdna-skills MCP server](https://glama.ai/mcp/servers/aikdna/kdna-skills/badges/score.svg)](https://glama.ai/mcp/servers/aikdna/kdna-skills) — Directory listing on [Glama MCP Servers](https://glama.ai/mcp/servers/aikdna/kdna-skills).

---

## Three Built-In Collaboration Guardrails

1. **Start from your real choices—no expert title or finished theory needed.** Everyone already holds concrete preferences, taste, and stop-boundaries worth carrying across Agents. `kdna-creator` lets you start from a few lived choices or hand-revised drafts while keeping personal stance, editorial synthesis, and external `sources` cleanly distinct and verification honest (never calling same-session rehearsal a "blind test").
2. **Never unzip `.kdna` containers as raw text.** `kdna-loader` always enters through `kdna read` (`catalog` → `exact_selection`) so supporting premises, boundaries, conditional exceptions, and conflict brakes stay attached.
3. **Explicit user choice per task.** Installing a skill or keeping a `.kdna` file on disk never activates it silently across unrelated sessions, and reading content never grants file-write, network, or external execution authority.

### Optional Host Hooks (`kdna.lock`)

`scripts/kdna-agent-hook.mjs` is a pure-Node, zero-bash hook runner for `session-start`, `pre-tool-use`, and `stop`. Run `node scripts/kdna-agent-hook.mjs --help` for every flag. `pre-tool-use` detects high-risk commands (`git push`, recursive force delete, destructive SQL, package publish, cloud deploy, production migration/delete) and emits a conflict-brake reminder; the reminder itself never blocks (`action_authorized: false`).

Add `--strict` to make the hook fail closed: a high-risk command exits `2` when the `kdna.lock` baseline is absent, invalid, omits a required `artifact_digest`/`sha256` (`lock_invalid`), or reports missing/digest-mismatched asset bytes, and a verified digest-pinned baseline still returns `high_risk_reminder` with exit `0`. The shipped [`integrations/claude-code/hooks.json`](./integrations/claude-code/hooks.json) enables `--strict` for `pre-tool-use`; other Host guides use the reminder-only invocation and explain how to opt in where the Host honors exit code `2`.

---

## Repository Verification & License

```sh
node scripts/check-current-names.mjs
node scripts/validate-creation-agent.js
node scripts/validate-agent-support.js
node --test scripts/test-*.mjs
```

Code is licensed under [Apache-2.0](./LICENSE).
