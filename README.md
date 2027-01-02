<div align="center">

# KDNA Skills & Local MCP Server

**Agent Skills (`kdna-creator`, `kdna-loader`) and local stdio MCP server (`@aikdna/kdna-mcp-server@0.12.0`) for co-creating, selectively reading, and evolving `.kdna` judgment works.**

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](./LICENSE)
[![Container 0.6.0](https://img.shields.io/badge/Container-0.6.0-0ea5e9.svg)](https://github.com/aikdna/kdna)
[![CLI @aikdna/kdna-cli@0.50.0](https://img.shields.io/badge/CLI-0.50.0-cb3837.svg)](https://www.npmjs.com/package/@aikdna/kdna-cli)
[![MCP @aikdna/kdna-mcp-server@0.12.0](https://img.shields.io/badge/MCP-0.12.0-6366f1.svg)](https://www.npmjs.com/package/@aikdna/kdna-mcp-server)
[![Glama MCP Server](https://glama.ai/mcp/servers/aikdna/kdna-skills/badges/score.svg)](https://glama.ai/mcp/servers/aikdna/kdna-skills)

**English** | [简体中文](./README.zh.md) · [Website](https://aikdna.com) · [Exemplars & Benchmarks](https://aikdna.com/en/explore/systems) · [Downloads](https://aikdna.com/en/downloads) · [Integration Guide](https://aikdna.com/en/docs/integrations)

</div>

---

When you work with Claude Code, Claude Desktop, Codex, Cursor, OpenCode, Copilot, Antigravity, or WorkBuddy, these skills help your agent turn your real choices, lived experience, writings, or reference corpora into structured `.kdna` judgment works, protect sensitive files locally with a passphrase, and load only the judgments relevant to a task with their premises, conditional exceptions, and stop-boundaries intact.

Every workflow here is **permanently account-free** and runs locally on **Node.js `>=22`** (`@aikdna/kdna-cli@0.50.0` · `@aikdna/kdna-mcp-server@0.12.0` · Python `pip install aikdna==1.0.2`). Unified capacity bounds: `16 MiB` client single-file limit, `24 MiB` encrypted/logical container ceiling, and `64 MiB` internal decompressed safety cap.

## Copy 1 Prompt to Your Agent (Install & Verify in 60 Seconds)

Paste this directly into Claude Code, Codex, Cursor, OpenCode, Copilot, Antigravity, or WorkBuddy:

> *"Verify I have Node.js `>=22`, pull the verified public `.kdna` exemplar via `npx -y @aikdna/kdna-cli@0.50.0 pull aikdna/code-review-system --lang en --out code-review-system.en.kdna`, and run `npx -y @aikdna/kdna-cli@0.50.0 read code-review-system.en.kdna --mode catalog --allow-read --format human` to show me its judgment catalog (for small `<= 25`-judgment, `<= 32 KiB` taste files you can also use `--all`). Once verified, ask which Host I use and offer to install persistent `kdna-loader` + `kdna-creator` skills from `https://github.com/aikdna/kdna-skills`."*

## 10-Second Quickstart

You do **not** need to clone this repository to pull, read, or create `.kdna` works:

```sh
# 1. Pull an account-free verified public .kdna work and inspect its catalog
npx -y @aikdna/kdna-cli@0.50.0 pull aikdna/code-review-system --lang en --out code-review-system.en.kdna
npx -y @aikdna/kdna-cli@0.50.0 read code-review-system.en.kdna --mode catalog --allow-read --format human

# 2. Or bind any local .kdna file directly to an MCP-capable client (local stdio)
npx -y @aikdna/kdna-mcp-server@0.12.0 --asset /absolute/path/to/code-review-system.en.kdna --allow-read
```

**Zero-clone entry guides for any tool-capable agent:**
- **Create a `.kdna` work (`create.md`):** Give your agent [`https://aikdna.com/create.md`](https://aikdna.com/create.md) (Mainland China mirror: [`https://aikdna.cn/create.md`](https://aikdna.cn/create.md)) and ask it to distill your choices, revisions, writings, or reference materials using `npx -y @aikdna/kdna-cli@0.50.0`.
- **Use a received `.kdna` work (`use.md`):** Give your agent [`https://aikdna.com/use.md`](https://aikdna.com/use.md) (Mainland China mirror: [`https://aikdna.cn/use.md`](https://aikdna.cn/use.md)) alongside any `.kdna` file path.

---

## Native Plugin Manifests (Claude Code, Codex, Antigravity)

This repository ships thin declarative plugin manifests that reuse the root [`kdna-loader/`](./kdna-loader/SKILL.md), [`kdna-creator/`](./kdna-creator/SKILL.md), warn-only lifecycle hooks, and explicit operator-bound MCP templates (zero duplicated skill files, zero new runtime, zero directory scanning):

| Host | Repository Manifests | Repository-Based Commands / Usage |
| --- | --- | --- |
| **Claude Code** | [`.claude-plugin/marketplace.json`](./.claude-plugin/marketplace.json), [`.claude-plugin/plugin.json`](./.claude-plugin/plugin.json) | `claude plugin marketplace add aikdna/kdna-skills` then `claude plugin install kdna@aikdna-kdna-skills` |
| **OpenAI Codex** | [`.agents/plugins/marketplace.json`](./.agents/plugins/marketplace.json), [`.codex-plugin/plugin.json`](./.codex-plugin/plugin.json) | `codex plugin marketplace add aikdna/kdna-skills` |
| **Antigravity** | [`plugin.json`](./plugin.json) | Register/load this checkout as a native plugin (or install skills via `bash install.sh --antigravity`) |

Security invariants across all three manifests: MCP templates require an explicit operator-selected `--asset /absolute/path/to/selected.kdna --allow-read` binding (never scanning directories or auto-binding paths), and shipped hooks default to warn-only (`exit 0`) so non-KDNA repositories are never blocked. These manifests are validated locally in this repository; external third-party directory/store listings are tracked separately.

---

## Persistent Skills Install (`kdna-creator` + `kdna-loader`)

Install both skills locally when you want persistent host skill discovery, multi-file `.kdna-work/` staging, and single-source revision workflows without fetching remote URLs each time:

```sh
git clone https://github.com/aikdna/kdna-skills && cd kdna-skills
# macOS / Linux:
bash install.sh --claude      # or: --codex | --cursor | --opencode | --copilot | --antigravity | --workbuddy | --dir <skills-root>
# Cross-platform Node.js installer (also writes MCP client config with --mcp-config):
node scripts/install-cross-platform.mjs --workbuddy --mcp-config
```

<details>
<summary><strong>Supported Agent Hosts, Windows PowerShell &amp; Offline Installer Details</strong></summary>

```powershell
# Windows 10/11 PowerShell (prefix `powershell -ExecutionPolicy Bypass -File` on default Restricted setups):
.\install.ps1 -WorkBuddy -McpConfig   # or: -Claude | -Codex | -Cursor | -OpenCode | -Copilot | -Antigravity | -Dir <skills-root>
```

```sh
# Optional: install offline vendored read-only dependency graph for local MCP server
bash install-cli.sh
# Mainland China npm timeout fallback only:
npx --registry=https://registry.npmmirror.com -y @aikdna/kdna-cli@0.50.0 --help
```

| Agent Host | Install Command (`install.sh` / `install.ps1` / `scripts/install-cross-platform.mjs`) | Target Directory |
| --- | --- | --- |
| Claude Code | `bash install.sh --claude` / `.\install.ps1 -Claude` | `~/.claude/skills/` |
| Codex | `bash install.sh --codex` / `.\install.ps1 -Codex` | `~/.codex/skills/` |
| Cursor | `bash install.sh --cursor` / `.\install.ps1 -Cursor` | `~/.cursor/skills/` |
| OpenCode / Copilot | `bash install.sh --opencode` or `--copilot` / `.\install.ps1 -OpenCode` | `~/.agents/skills/` |
| Antigravity | `bash install.sh --antigravity` / `.\install.ps1 -Antigravity` | `~/.gemini/config/skills/` |
| WorkBuddy | `bash install.sh --workbuddy` / `.\install.ps1 -WorkBuddy` | `~/.workbuddy/skills/` |
| Custom directory | `bash install.sh --dir /path/to/skills` / `.\install.ps1 -Dir C:\path\to\skills` | Explicit path |

The installers place **both** [`kdna-loader`](./kdna-loader/SKILL.md) (plus [`kdna-loader/references/`](./kdna-loader/references/cli-and-mcp-workflows.md) for task-scoped selective reading, `catalog` routing cues, `--password-env` unlock, and multi-asset conflict arbitration) and [`kdna-creator`](./kdna-creator/SKILL.md) (3-path craft, large-corpus `.kdna-work/` staging, 3-tier verification gates separating `FORMAT_VALID`, `CRAFT_CHECKED` via `kdna lint`, and `HUMAN_APPROVED`, single-source `draft.json` revision, offline protection, plus `kdna.draft/1` schema & 16-method role references under [`kdna-creator/references/`](./kdna-creator/references/)). Re-running with identical files exits `0`; modified local files exit `2` unless `--force`/`--upgrade` is passed (`--only loader|creator` is also supported).

</details>

---

## Starter Prompts (Copy & Paste to Your Agent)

Try these directly in Claude Code, Codex, Cursor, OpenCode, Copilot, Antigravity, or WorkBuddy (**Node.js `>=22`**). For human reading or local desktop authoring on macOS, get **KDNA Reader `v0.4.1`** at [`aikdna.com/en/downloads`](https://aikdna.com/en/downloads) ([`aikdna/kdna-reader`](https://github.com/aikdna/kdna-reader) · [GitHub Releases](https://github.com/aikdna/kdna-reader-releases)) or **KDNA Work `v0.3.1`** (`brew install --cask aikdna/tap/kdna-work`). Explore bilingual exemplars and clean benchmarks at [`aikdna.com/en/explore/systems`](https://aikdna.com/en/explore/systems) ([Human-Sounding Writing `v1.1.0`](https://aikdna.com/en/explore/human-writing) · [Code Review `v1.1.0`](https://aikdna.com/en/explore/code-review)), or grab the canonical ***AIKDNA Whitepaper* `2.2.2`** (*《AIKDNA白皮书》* by Zhang Ling / 张零, `CC BY 4.0`, `44` judgments, `7` conflict brakes, `6` conditional exceptions, `en` & `zh-CN`) from [`dl.aikdna.com/whitepaper/2.2.2/`](https://dl.aikdna.com/whitepaper/2.2.2/kdna-whitepaper-2.2.2.en.kdna) ([`.sha256`](https://dl.aikdna.com/whitepaper/2.2.2/kdna-whitepaper-2.2.2.en.kdna.sha256) · GitHub fallback: [`aikdna/kdna-assets`](https://github.com/aikdna/kdna-assets/releases/tag/kdna-whitepaper-2.2.2) · Zenodo DOI [`10.5281/zenodo.24942588`](https://doi.org/10.5281/zenodo.24942588)):

1. **Direct-read *AIKDNA Whitepaper* `2.2.2` (zero repo setup):**
   > *"Download `https://dl.aikdna.com/whitepaper/2.2.2/kdna-whitepaper-2.2.2.en.kdna` (verifying its `.sha256`, or pull via `npx -y @aikdna/kdna-cli@0.50.0 pull aikdna/kdna-whitepaper --version 2.2.2 --lang en`), run `npx -y @aikdna/kdna-cli@0.50.0 read kdna-whitepaper-2.2.2.en.kdna --mode overview --budget-strategy degrade --format human --allow-read` for a 1-call whole-work overview, or run `--mode catalog --format human --allow-read` and read only the 1–5 relevant judgments for my question via `--mode exact_selection --judgment-id <id1,id2> --format human --allow-read`."*
2. **Apply any local `.kdna` work to a real task (`/use.md` or `kdna-loader`):**
   > *"Follow `https://aikdna.com/use.md` (or `kdna-loader`) with `/absolute/path/work.kdna` for this task: `<your task>`. Read `--mode catalog --format human --allow-read` first, select only the 1–5 relevant judgment IDs via `--mode exact_selection --format human` (`0` is valid if none apply), preserve boundaries and conditional exceptions, and tell me which judgments shaped your answer."*
3. **Co-create a new `.kdna` judgment work (`/create.md` or `kdna-creator`):**
   > *"Follow `https://aikdna.com/create.md` (or `kdna-creator/SKILL.md`) with `npx -y @aikdna/kdna-cli@0.50.0` to turn my choices, experience, writings, or authorized reference materials on `<topic>` into a validated `0.6.0` `.kdna` work (show me a layered `Adopt / Revise / Reject` review table and `kdna review` proof sheet before delivering `<folder>/first.kdna`)."*
4. **Compare two versions before adopting an update:**
   > *"Compare `first.kdna` and `revised.kdna` with `npx -y @aikdna/kdna-cli@0.50.0 diff first.kdna revised.kdna --format human`, explain which judgments, boundaries, or exceptions changed, and wait for my confirmation before switching files."*
5. **Turn recent real-world revisions or taste shifts (`preference_shift`) into a reviewable `kdna diff` candidate:**
   > *"Here are two drafts I recently revised by hand (or a recent choice and taste shift I noticed). Do not overwrite `my-work.kdna` in place—extract what changed in my priorities, taste (`preference_shift`), or stop-boundaries, compile a sibling candidate via `npx -y @aikdna/kdna-cli@0.50.0`, run `npx -y @aikdna/kdna-cli@0.50.0 diff my-work.kdna candidate.kdna --format human`, and wait for my confirmation before switching files."*

---

## Local stdio MCP Server (`@aikdna/kdna-mcp-server@0.12.0`)

For MCP-capable clients that prefer structured tool calls over shell commands, [`@aikdna/kdna-mcp-server@0.12.0`](./mcp-server/README.md) (Official MCP Registry ID `io.github.aikdna/kdna-mcp-server`, built on Core `0.39.3` / Read `0.16.0` / CLI `0.50.0`, negotiating MCP `2026-07-28` / `2025-*` / `2024-11-05`) reads strictly from an explicit operator-bound file allowlist—never scanning directories or rebinding mid-process:

```json
{
  "mcpServers": {
    "kdna": {
      "command": "npx",
      "args": ["-y", "@aikdna/kdna-mcp-server@0.12.0", "--asset", "/absolute/path/to/work.kdna", "--allow-read"]
    }
  }
}
```

<details>
<summary><strong>MCP Tools, Resources, Password Binding &amp; Architecture Guides</strong></summary>

- **Default `tools/list` (4 core tools, compact schema):** `kdna.catalog` (single/multi-asset + `view: "overview"|"catalog"`), `kdna.read` (compact `kdna.read.compact/1.2.0` by default with `presentation: "body"|"full"|"raw"` opt-out, bounded `all: true` for `<= 25` judgments and `<= 32 KiB`, auto-defaults `asset_id`/`asset_version`/`budget_bytes` on 1-asset bindings, plus `expand_handle`), `kdna.diff`, and `kdna.propose` (`human_only`, `auto_apply_allowed: false`). Legacy tool names (`kdna.overview`, `kdna.overview_all`, `kdna.catalog_all`, `kdna.expand`, `kdna.reload`, `kdna.audit`, `kdna.binding-status` / `kdna.binding_status`, `kdna.inspect`, `kdna.cancel`) remain transparently callable via `tools/call`.
- **Session & resources:** FIFO session queue and MCP `resources` exposure for bound assets.
- **Zero-disk password binding:** Pass `--password-keychain <service[:account]>`, `--password-cmd <cmd>`, `--password-file <0600-path>`, or `--password-fd <n>` (`--password-slot-index <0-15>`) for a single protected file; for multiple protected files, attach `--asset-password-keychain`, `--asset-password-cmd`, `--asset-password-file`, or `--asset-password-fd` (`--asset-slot-index <0-15>`) immediately after each `--asset`.
- **Guides & host configs:** [`mcp-server/README.md`](./mcp-server/README.md), [`integrations/claude-desktop/README.md`](./integrations/claude-desktop/README.md), [`docs/GETTING_STARTED.md`](./docs/GETTING_STARTED.md), [`docs/dual-layer-wiki-and-kdna.md`](./docs/dual-layer-wiki-and-kdna.md), [`docs/host-consumption-and-streaming.md`](./docs/host-consumption-and-streaming.md), and [`integrations/`](./integrations).
- **Directory listing:** [Glama MCP Servers (`aikdna/kdna-skills`)](https://glama.ai/mcp/servers/aikdna/kdna-skills).

</details>

---

## Three Built-In Collaboration Guardrails

1. **Start from your real choices—no expert title or finished theory needed.** Everyone already holds concrete priorities, taste, and stop-boundaries worth carrying across agents. `kdna-creator` lets you start from a few lived choices or hand-revised drafts while keeping personal stance, editorial synthesis, and external `sources` distinct and verification honest (never calling same-session rehearsal a "blind test").
2. **Never unzip `.kdna` containers as raw text.** `kdna-loader` always enters through `kdna read` (`catalog` → `exact_selection`) so supporting premises, boundaries, conditional exceptions, and conflict brakes stay attached.
3. **Explicit user choice per task.** Installing a skill or keeping a `.kdna` file on disk never activates it silently across unrelated sessions, and reading content never grants file-write, network, or external execution authority.

<details>
<summary><strong>Optional Host Hooks (<code>kdna.lock</code>)</strong></summary>

`scripts/kdna-agent-hook.mjs` is a pure-Node, zero-bash hook runner for `session-start`, `pre-tool-use`, and `stop` (run `node scripts/kdna-agent-hook.mjs --help` for all flags). `pre-tool-use` detects high-risk commands (`git push`, recursive force delete, destructive SQL, package publish, cloud deploy, production migration/delete) and emits a conflict-brake reminder; the reminder itself never blocks (`action_authorized: false`).

The shipped [`integrations/claude-code/hooks.json`](./integrations/claude-code/hooks.json) and other host guides default to **warn-only / non-blocking (`exit 0`)**, so non-KDNA repositories or workspaces without `kdna.lock` are never blocked on `Bash`, `Write`, or `Edit`. Explicitly append `--strict` to opt in to fail-closed blocking (`exit 2`) when a KDNA-locked repository's `kdna.lock` baseline is absent, invalid, omits `artifact_digest`/`sha256` (`lock_invalid`), reports missing/digest-mismatched asset bytes (`KDNA_LOCK_DIGEST_MISMATCH`), or fails a required `kdna.evidence-receipt/0.1` check (`KDNA_EVIDENCE_STALE_HEAD`), while a verified digest-pinned baseline returns `high_risk_reminder` with exit `0`.

</details>

<details>
<summary><strong>Repository Verification Commands</strong></summary>

```sh
node scripts/check-current-names.mjs
node scripts/validate-creation-agent.js
node scripts/validate-agent-support.js
node --test scripts/test-*.mjs evals/polishing-eval/polishing-eval.test.mjs
```

</details>

---

## License

Code is licensed under [Apache-2.0](./LICENSE).
