<div align="center">

# KDNA Skills 与本地 MCP 服务

**面向 `.kdna` 判断作品共创、按需读取与持续演进的 Agent 技能包（`kdna-creator`、`kdna-loader`）及本地 stdio MCP 服务（`@aikdna/kdna-mcp-server@0.12.0`）。**

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](./LICENSE)
[![Container 0.6.0](https://img.shields.io/badge/Container-0.6.0-0ea5e9.svg)](https://github.com/aikdna/kdna)
[![CLI @aikdna/kdna-cli@0.50.0](https://img.shields.io/badge/CLI-0.50.0-cb3837.svg)](https://www.npmjs.com/package/@aikdna/kdna-cli)
[![MCP @aikdna/kdna-mcp-server@0.12.0](https://img.shields.io/badge/MCP-0.12.0-6366f1.svg)](https://www.npmjs.com/package/@aikdna/kdna-mcp-server)
[![Glama MCP Server](https://glama.ai/mcp/servers/aikdna/kdna-skills/badges/score.svg)](https://glama.ai/mcp/servers/aikdna/kdna-skills)

[English](./README.md) | **简体中文** · [官方网站](https://aikdna.com/zh) · [对比案例与实测](https://aikdna.com/zh/explore/systems) · [下载中心](https://aikdna.com/zh/downloads) · [集成指南](https://aikdna.com/zh/docs/integrations)

</div>

---

在 Claude Code、Claude Desktop、Codex、Cursor、OpenCode、Copilot、Antigravity 或 WorkBuddy 中使用这套技能，你的 Agent 就能协助你把真实的选择、经验、文稿或参考资料提炼成结构清晰的 `.kdna` 判断作品，在本地用口令加密保护敏感文件，并在具体任务中只读取相关判断，同时完整保留前提、条件例外与停手边界。

本仓库全部流程**永久无需注册任何在线账号**，基于 **Node.js `>=22`** 在本地直接运行（`@aikdna/kdna-cli@0.50.0` · `@aikdna/kdna-mcp-server@0.12.0` · Python `pip install aikdna==1.0.2`）。统一容量边界：桌面/移动端单文件上限 `16 MiB`、加密/逻辑容器上限 `24 MiB`、内部解压防炸弹硬上限 `64 MiB`。

## 复制一句提示词给 Agent（1 分钟安装并验证）

把下面这段话直接发给 Claude Code、Codex、Cursor、OpenCode、Copilot、Antigravity 或 WorkBuddy：

> *“请先确认本机已安装 Node.js `>=22`，用 `npx -y @aikdna/kdna-cli@0.50.0 pull aikdna/code-review-system --lang zh-CN --out code-review-system.zh-CN.kdna` 拉取官方公开示范作品，再运行 `npx -y @aikdna/kdna-cli@0.50.0 read code-review-system.zh-CN.kdna --mode catalog --allow-read --format human` 给我看目录（`<= 25` 条且 `<= 32 KiB` 的小文件也支持 `--all` 一次精读）。跑通后问我用哪个客户端，并按我的选择从 `https://github.com/aikdna/kdna-skills` 安装 `kdna-loader` 和 `kdna-creator` 技能。”*

## 10 秒快速开始

拉取、精读或创作 `.kdna` 作品，**无需先克隆本仓库**：

```sh
# 1. 免账号拉取官方校验通过的公开 .kdna 作品，并查看目录
npx -y @aikdna/kdna-cli@0.50.0 pull aikdna/code-review-system --lang zh-CN --out code-review-system.zh-CN.kdna
npx -y @aikdna/kdna-cli@0.50.0 read code-review-system.zh-CN.kdna --mode catalog --allow-read --format human

# 2. 或直接把本地 .kdna 文件以只读 stdio 方式接入支持 MCP 的客户端
npx -y @aikdna/kdna-mcp-server@0.12.0 --asset /绝对路径/code-review-system.zh-CN.kdna --allow-read
```

**免克隆在线入口（直接发给支持终端命令的 Agent）：**
- **创作 `.kdna` 作品（`create.md`）：** 把 [`https://aikdna.com/create.md`](https://aikdna.com/create.md)（国内镜像：[`https://aikdna.cn/create.md`](https://aikdna.cn/create.md)）交给 Agent，从你的真实选择、改稿记录、既有文稿或参考资料出发，使用 `npx -y @aikdna/kdna-cli@0.50.0` 共创。
- **使用收到的 `.kdna` 作品（`use.md`）：** 把 [`https://aikdna.com/use.md`](https://aikdna.com/use.md)（国内镜像：[`https://aikdna.cn/use.md`](https://aikdna.cn/use.md)）连同 `.kdna` 文件路径交给 Agent。

---

## 原生插件清单（Claude Code、Codex、Antigravity）

本仓库内置三套薄声明式插件清单，直接复用根目录既有 [`kdna-loader/`](./kdna-loader/SKILL.md)、[`kdna-creator/`](./kdna-creator/SKILL.md)、默认仅告警（warn-only）生命周期钩子与操作方显式绑定的本地 MCP 模板（直接复用根目录技能文件、无额外运行时、绝不扫描磁盘目录）：

| 宿主 | 仓库内清单文件 | 基于本仓库的安装/接入命令 |
| --- | --- | --- |
| **Claude Code** | [`.claude-plugin/marketplace.json`](./.claude-plugin/marketplace.json)、[`.claude-plugin/plugin.json`](./.claude-plugin/plugin.json) | `claude plugin marketplace add aikdna/kdna-skills` 后执行 `claude plugin install kdna@aikdna-kdna-skills` |
| **OpenAI Codex** | [`.agents/plugins/marketplace.json`](./.agents/plugins/marketplace.json)、[`.codex-plugin/plugin.json`](./.codex-plugin/plugin.json) | `codex plugin marketplace add aikdna/kdna-skills` |
| **Antigravity** | [`plugin.json`](./plugin.json) | 作为原生插件目录加载本仓库（或执行 `bash install.sh --antigravity` 安装技能） |

三套清单共同遵守以下安全不变量：MCP 配置模板强制要求操作方显式传入 `--asset /绝对路径/selected.kdna --allow-read`（绝不扫描目录或允许模型自动选文件），且默认钩子保持仅告警（退出码 `0`），绝不阻断非 KDNA 仓库。以上清单目前随本仓库本地校验交付，不包含未实际完成的第三方商店上架声明。

---

## 本地持久化安装 Skills（`kdna-creator` + `kdna-loader`）

希望 Agent 长期内置本地技能发现、多文件语料暂存（`.kdna-work/`）与基于 `draft.json` 的修订流程时，可克隆本仓库并按客户端安装：

```sh
git clone https://github.com/aikdna/kdna-skills && cd kdna-skills
# macOS / Linux：
bash install.sh --claude      # 可选：--codex | --cursor | --opencode | --copilot | --antigravity | --workbuddy | --dir <目录>
# 跨平台 Node.js 安装器（加 --mcp-config 可同时写入 MCP 客户端配置）：
node scripts/install-cross-platform.mjs --workbuddy --mcp-config
```

<details>
<summary><strong>支持的 Agent 客户端、Windows PowerShell 与离线安装说明</strong></summary>

```powershell
# Windows 10/11 PowerShell（若默认受限策略阻止执行，请前缀 `powershell -ExecutionPolicy Bypass -File`）：
.\install.ps1 -WorkBuddy -McpConfig   # 可选：-Claude | -Codex | -Cursor | -OpenCode | -Copilot | -Antigravity | -Dir <目录>
```

```sh
# 可选：为本地 MCP 服务安装离线校验依赖图
bash install-cli.sh
# 仅当国内直连 npm 超时时使用镜像回退：
npx --registry=https://registry.npmmirror.com -y @aikdna/kdna-cli@0.50.0 --help
```

| Agent 客户端 | 安装命令（`install.sh` / `install.ps1` / `scripts/install-cross-platform.mjs`） | 安装目录 |
| --- | --- | --- |
| Claude Code | `bash install.sh --claude` / `.\install.ps1 -Claude` | `~/.claude/skills/` |
| Codex | `bash install.sh --codex` / `.\install.ps1 -Codex` | `~/.codex/skills/` |
| Cursor | `bash install.sh --cursor` / `.\install.ps1 -Cursor` | `~/.cursor/skills/` |
| OpenCode / Copilot | `bash install.sh --opencode` 或 `--copilot` / `.\install.ps1 -OpenCode` | `~/.agents/skills/` |
| Antigravity | `bash install.sh --antigravity` / `.\install.ps1 -Antigravity` | `~/.gemini/config/skills/` |
| WorkBuddy | `bash install.sh --workbuddy` / `.\install.ps1 -WorkBuddy` | `~/.workbuddy/skills/` |
| 自定义目录 | `bash install.sh --dir /path/to/skills` / `.\install.ps1 -Dir C:\path\to\skills` | 显式指定路径 |

安装器会向指定客户端同时安装 [`kdna-loader`](./kdna-loader/SKILL.md)（含 [`kdna-loader/references/`](./kdna-loader/references/cli-and-mcp-workflows.md) 按任务范围精确读取、`catalog` 路由线索、`--password-env` 解锁与多资产冲突裁决）与 [`kdna-creator`](./kdna-creator/SKILL.md)（三路径共创、以 `draft.json` 为主源的修订流程、三层分级门禁 `FORMAT_VALID` / `CRAFT_CHECKED`（`kdna lint`）/ `HUMAN_APPROVED` 与离线加密；进阶 `kdna.draft/1` 结构与 16 种形成方法参考见 [`kdna-creator/references/`](./kdna-creator/references/)）。重复执行且文件一致时返回 `0`；本地已有修改时返回 `2`，除非显式传入 `--force` / `--upgrade`（亦支持 `--only loader|creator`）。

</details>

---

## 开箱即用的 Agent 协作提示词（直接复制）

在 Claude Code、Cursor、Codex、OpenCode、Copilot、Antigravity 或 WorkBuddy 中直接粘贴即可使用（需 **Node.js `>=22`**）。想在 macOS 桌面端阅读或本地创作 `.kdna` 作品，可下载 **KDNA Reader `v0.4.2`**（[`aikdna.com/zh/downloads`](https://aikdna.com/zh/downloads) · [`aikdna/kdna-reader`](https://github.com/aikdna/kdna-reader) · [GitHub Releases](https://github.com/aikdna/kdna-reader-releases)）或 **KDNA Work `v0.3.2`**（`brew install --cask aikdna/tap/kdna-work`）。官方双语示范体系与无泄漏实测见 [`aikdna.com/zh/explore/systems`](https://aikdna.com/zh/explore/systems)（[活人感写作 `v1.1.0`](https://aikdna.com/zh/explore/human-writing) · [代码审查 `v1.1.0`](https://aikdna.com/zh/explore/code-review)）；官方示范作品 **《AIKDNA白皮书》`2.2.2`**（张零 / Zhang Ling · `CC BY 4.0` · `44` 条判断 / `7` 条冲突刹车 / `6` 条条件例外，中英双语）可免登录获取：主镜像 [`dl.aikdna.com/whitepaper/2.2.2/`](https://dl.aikdna.com/whitepaper/2.2.2/kdna-whitepaper-2.2.2.zh-CN.kdna)（[`.sha256`](https://dl.aikdna.com/whitepaper/2.2.2/kdna-whitepaper-2.2.2.zh-CN.kdna.sha256) · GitHub 备用镜像：[`aikdna/kdna-assets`](https://github.com/aikdna/kdna-assets/releases/tag/kdna-whitepaper-2.2.2) · Zenodo 永久 DOI [`10.5281/zenodo.24942588`](https://doi.org/10.5281/zenodo.24942588)）：

1. **免配置直接让 Agent 精读《AIKDNA白皮书》`2.2.2`：**
   > *“请获取 `kdna-whitepaper-2.2.2.zh-CN.kdna`（通过 `npx -y @aikdna/kdna-cli@0.50.0 pull aikdna/kdna-whitepaper --version 2.2.2 --lang zh-CN`，或下载 `https://dl.aikdna.com/whitepaper/2.2.2/kdna-whitepaper-2.2.2.zh-CN.kdna` 并核验 `.sha256`）。需要整体导览时用 `npx -y @aikdna/kdna-cli@0.50.0 read kdna-whitepaper-2.2.2.zh-CN.kdna --mode overview --budget-strategy degrade --format human --allow-read` 一次获取整份概览；针对具体问题时先用 `--mode catalog --format human --allow-read` 查看目录，再用 `--mode exact_selection --judgment-id <id1,id2> --format human --allow-read` 精读 1–5 条相关判断。”*
2. **在真实任务中采用本地 `.kdna` 判断作品（按需加载，不硬塞全文）：**
   > *“请按 `https://aikdna.cn/use.md`（或已安装的 `kdna-loader`）读取 `/绝对路径/work.kdna` 来协助完成这项任务：`<你的任务>`。先用 `--mode catalog --format human --allow-read` 查看目录，只选取真正相关的 1–5 条判断 ID（都不适用则选 0 条），用 `--mode exact_selection --format human --allow-read` 精读并完整保留边界与条件例外，最后告诉我采用了哪几条判断。”*
3. **与 AI 共创你的第一份 `.kdna` 判断作品（`/create.md` 或 `kdna-creator`）：**
   > *“请按 `https://aikdna.cn/create.md`（或已安装的 `kdna-creator/SKILL.md`）配合 `npx -y @aikdna/kdna-cli@0.50.0`，围绕我接下来提供的选择、经验、既有文稿或参考资料，帮我整理分层审阅表（采用 / 修改 / 舍弃）与 `kdna review` 审阅单，确认后生成校验通过的 `0.6.0` `.kdna` 判断作品。”*
4. **升级版本前先看清改了什么：**
   > *“请用 `npx -y @aikdna/kdna-cli@0.50.0 diff first.kdna revised.kdna --format human` 对比两个版本，向我说明新增、删减或收紧了哪些判断、边界与条件例外，等我确认后再切换。”*
5. **把近期改稿摩擦或品味变化（`preference_shift`）沉淀为可审阅的 `kdna diff` 候选版本：**
   > *“下面是我最近亲手改过的两份草稿（或一次新的取舍与品味变化）。请勿直接覆盖 `my-work.kdna`——先提炼其中体现的优先序、品味变化（`preference_shift`）或停手边界，用 `npx -y @aikdna/kdna-cli@0.50.0` 生成旁路候选文件并运行 `npx -y @aikdna/kdna-cli@0.50.0 diff my-work.kdna candidate.kdna --format human`，等我确认后再决定是否切换。”*

---

## 本地 stdio MCP 服务（`@aikdna/kdna-mcp-server@0.12.0`）

面向偏好结构化工具调用的 MCP 客户端，[`@aikdna/kdna-mcp-server@0.12.0`](./mcp-server/README.md)（Official MCP Registry 标识 `io.github.aikdna/kdna-mcp-server`，基于 Core `0.39.3` / Read `0.16.0` / CLI `0.50.0`，支持 MCP `2026-07-28` / `2025-*` / `2024-11-05` 协议协商）只读取操作者显式绑定的文件白名单，绝不扫描目录或中途换绑：

```json
{
  "mcpServers": {
    "kdna": {
      "command": "npx",
      "args": ["-y", "@aikdna/kdna-mcp-server@0.12.0", "--asset", "/绝对路径/work.kdna", "--allow-read"]
    }
  }
}
```

<details>
<summary><strong>MCP 工具清单、Resources、口令绑定与架构指南</strong></summary>

- **默认 `tools/list`（4 个核心工具，精简 schema）：** `kdna.catalog`（单/多资产目录及 `view: "overview"|"catalog"`）、`kdna.read`（默认返回精简 `compact` 视图 `kdna.read.compact/1.2.0`，可用 `presentation: "body"|"full"|"raw"` 退出；支持受控 `all: true`，上限 `<= 25` 条且 `<= 32 KiB`；单资产自动默认 `asset_id`/`asset_version`/`budget_bytes`，并支持 `expand_handle`）、`kdna.diff` 与 `kdna.propose`（`human_only`、`auto_apply_allowed: false`）。全部旧工具名（`kdna.overview`、`kdna.overview_all`、`kdna.catalog_all`、`kdna.expand`、`kdna.reload`、`kdna.audit`、`kdna.binding-status` / `kdna.binding_status`、`kdna.inspect`、`kdna.cancel`）仍通过 `tools/call` 保持向后兼容。
- **会话与资源：** 内置 FIFO 会话队列并向客户端暴露绑定资产的 MCP `resources`。
- **零落盘口令绑定：** 单文件支持 `--password-keychain <service[:account]>`、`--password-cmd <cmd>`、`--password-file <0600路径>` 或 `--password-fd <n>`（可配 `--password-slot-index <0-15>`）；绑定多个加密保护文件时，把对应文件的 `--asset-password-keychain`、`--asset-password-cmd`、`--asset-password-file` 或 `--asset-password-fd`（可配 `--asset-slot-index <0-15>`）紧跟在对应 `--asset` 之后。
- **配置与架构文档：** [`mcp-server/README.md`](./mcp-server/README.md)、[`integrations/claude-desktop/README.md`](./integrations/claude-desktop/README.md)、[`docs/GETTING_STARTED.zh.md`](./docs/GETTING_STARTED.zh.md)、[`docs/dual-layer-wiki-and-kdna.md`](./docs/dual-layer-wiki-and-kdna.md)、[`docs/host-consumption-and-streaming.md`](./docs/host-consumption-and-streaming.md) 与 [`integrations/`](./integrations)。
- **目录收录：** [Glama MCP Servers（`aikdna/kdna-skills`）](https://glama.ai/mcp/servers/aikdna/kdna-skills)。

</details>

---

## 内置的三条协作护栏

1. **从你真实的选择与停手边界出发——不必先有专家头衔或完整理论。** 每个人日常都在做值得跨 Agent 留存的具体取舍。`kdna-creator` 支持从几条真实偏好或亲手改过的草稿起步，同时严格区分个人立场、整理综合与外部 `sources`，并保持校验诚实（绝不把同会话演练冒充“盲测”）。
2. **禁止把 `.kdna` 解压成普通文本硬塞上下文。** `kdna-loader` 始终通过 `kdna read`（先看 `catalog`，再按需 `exact_selection`）进入作品，确保前提、停手边界、条件例外与冲突刹车不脱落。
3. **每次采用均需你的明确选择。** 安装技能或本地存有 `.kdna` 文件不会自动跨会话生效；读取判断内容也绝不授予文件改写、联网或外部执行权限。

<details>
<summary><strong>可选宿主钩子（<code>kdna.lock</code>）</strong></summary>

`scripts/kdna-agent-hook.mjs` 是纯 Node、零 bash 的钩子运行器，支持 `session-start`、`pre-tool-use` 与 `stop`（运行 `node scripts/kdna-agent-hook.mjs --help` 查看全部参数）。`pre-tool-use` 会识别高风险命令（`git push`、递归强删、破坏性 SQL、包发布、云部署、生产迁移/删除）并给出冲突刹车提醒；提醒本身不阻断（`action_authorized: false`）。

随仓库提供的 [`integrations/claude-code/hooks.json`](./integrations/claude-code/hooks.json) 与其他宿主指南默认采用**仅告警 / 不阻断（退出码 `0`）**，确保非 KDNA 仓库或未配置 `kdna.lock` 的工作区绝不会被拦截 `Bash`、`Write` 或 `Edit`。如需在已配置 `kdna.lock` 的仓库中启用 fail-closed 拦截（退出码 `2`），请显式附加 `--strict`：当 `kdna.lock` 缺失、无效、未固定 `artifact_digest`/`sha256`（`lock_invalid`）、锁定资产缺失/摘要不匹配（`KDNA_LOCK_DIGEST_MISMATCH`）或必需的 `kdna.evidence-receipt/0.1` 失效（`KDNA_EVIDENCE_STALE_HEAD`）时以退出码 `2` 拒绝；校验通过时仍返回 `high_risk_reminder` 且退出码为 `0`。

</details>

<details>
<summary><strong>本地校验命令</strong></summary>

```sh
node scripts/check-current-names.mjs
node scripts/validate-creation-agent.js
node scripts/validate-agent-support.js
node --test scripts/test-*.mjs evals/polishing-eval/polishing-eval.test.mjs
```

</details>

---

## 开源许可

代码采用 [Apache-2.0](./LICENSE) 开源许可。
