# 让你的 Agent 读懂并共创 KDNA（`kdna-skills`）

[English](./README.md) | 简体中文 · [官方网站](https://aikdna.com/zh) · [对比案例与实测](https://aikdna.com/zh/explore/systems) · [KDNA Reader (macOS)](https://aikdna.com/zh/downloads) · [集成指南](https://aikdna.com/zh/docs/integrations)

**面向 `.kdna` 判断作品共创、按需读取与持续演进的 Agent 技能包（`kdna-creator`、`kdna-loader`）及本地 MCP 服务。**

在使用 Claude Code、Codex、Cursor、OpenCode、Copilot、Antigravity 或 WorkBuddy 时，这套技能让你的 Agent 懂得如何协助你把真实的选择、品味、经验、文稿或参考资料提炼成结构清晰的 `.kdna` 判断作品、如何在本地用口令加密保护敏感文件，以及如何在具体任务中只读取相关判断并完整保留它的前提、条件例外与停手边界。

本仓库全部流程**永久无需注册任何在线账号**，基于 **Node.js `>=22`** 在本地直接运行（`@aikdna/kdna-cli@0.47.7` · `@aikdna/kdna-mcp-server@0.8.11`）。

---

## 免克隆快速开始（10 秒上手）

创作或使用 `.kdna` 作品**无需先克隆本仓库**。只要你的 Agent 支持终端命令（Node.js `>=22`），直接配合 `@aikdna/kdna-cli@0.47.7` 与在线入口文档即可开始：

- **创作 `.kdna` 作品（`create.md`）**：把 [`https://aikdna.com/create.md`](https://aikdna.com/create.md)（国内镜像：[`https://aikdna.cn/create.md`](https://aikdna.cn/create.md)）交给 Agent，从你的真实选择、改稿记录、既有文稿或参考资料出发，使用 `npx -y @aikdna/kdna-cli@0.47.7` 共创。
- **使用收到的 `.kdna` 作品（`use.md`）**：把 [`https://aikdna.com/use.md`](https://aikdna.com/use.md)（国内镜像：[`https://aikdna.cn/use.md`](https://aikdna.cn/use.md)）连同 `.kdna` 文件路径交给 Agent。
- **直接调用 CLI**：
  ```sh
  npx -y @aikdna/kdna-cli@0.47.7 --help
  # 或全局安装：
  npm install -g @aikdna/kdna-cli@0.47.7
  # 仅当国内直连 npm 超时时使用镜像回退：
  npx --registry=https://registry.npmmirror.com -y @aikdna/kdna-cli@0.47.7 --help
  ```

---

## 可选：本地持久化安装 Skills（`kdna-creator` + `kdna-loader`）

若希望 Agent 长期内置本地技能发现、多文件语料暂存（`.kdna-work/`）与单真相源修订流程，无需每次拉取远程说明，可克隆后按宿主安装：

```sh
git clone https://github.com/aikdna/kdna-skills && cd kdna-skills
# macOS / Linux (bash):
bash install.sh --claude      # 或选择：--codex | --cursor | --opencode | --copilot | --antigravity | --workbuddy | --dir <目录>
# 跨平台零 bash 安装器（0.9.0 源码候选 —— Windows 路径逻辑已做跨平台模拟测试，仍待实机验证）：
node scripts/install-cross-platform.mjs --workbuddy --mcp-config
# 可选：为本地只读 MCP 服务安装离线校验依赖图（0.9.0 源码候选，内置 CLI 0.47.8；npm 已发布基线仍为 0.8.11）：
bash install-cli.sh
```

```powershell
# Windows 10/11 (PowerShell；0.9.0 源码候选 —— 若默认受限策略阻止执行，请前缀 `powershell -ExecutionPolicy Bypass -File`；未安装本地 mcp-server/node_modules 时默认写入 @aikdna/kdna-mcp-server@0.8.11 的 npx.cmd 配置):
.\install.ps1 -WorkBuddy -McpConfig   # 或：-Claude | -Codex | -Cursor | -OpenCode | -Copilot | -Antigravity | -Dir <目录>
```

| Agent 客户端 | 安装命令（`install.sh` / `install.ps1` / `scripts/install-cross-platform.mjs`） |
| --- | --- |
| Claude Code | `bash install.sh --claude` / `.\install.ps1 -Claude` (`~/.claude/skills/`) |
| Codex | `bash install.sh --codex` / `.\install.ps1 -Codex` (`~/.codex/skills/`) |
| Cursor | `bash install.sh --cursor` / `.\install.ps1 -Cursor` (`~/.cursor/skills/`) |
| OpenCode / Copilot | `bash install.sh --opencode` 或 `--copilot` / `.\install.ps1 -OpenCode` (`~/.agents/skills/`) |
| Antigravity | `bash install.sh --antigravity` / `.\install.ps1 -Antigravity` (`~/.gemini/antigravity/skills/`) |
| WorkBuddy | `bash install.sh --workbuddy` / `.\install.ps1 -WorkBuddy` (`~/.workbuddy/skills/`) |
| 自定义目录 | `bash install.sh --dir /path/to/skills` / `.\install.ps1 -Dir C:\path\to\skills` |

- 安装器会向你明确指定的客户端同时安装 [`kdna-loader`](./kdna-loader/SKILL.md)（含 [`kdna-loader/references/`](./kdna-loader/references/cli-and-mcp-workflows.md) 按任务范围精确读取、`--password-env` 解锁与多资产冲突裁决）与 [`kdna-creator`](./kdna-creator/SKILL.md)（三路径共创、`draft.json` 单真相源修订、两层诚实校验与离线加密；进阶 `kdna.draft/1` 结构与 16 种形成方法参考见 [`kdna-creator/references/`](./kdna-creator/references/)）。重复执行且文件一致时返回 `0`；若本地已有修改则返回 `2`，除非显式传入 `--force` / `--upgrade`（亦支持 `--only loader|creator`）。

---

## 开箱即用的 Agent 协作提示词（一键复制）

在 Claude Code、Cursor、Codex、OpenCode、Copilot、Antigravity 或 WorkBuddy 中直接粘贴即可使用（需 **Node.js `>=22`**）。若需在 macOS 桌面端亲自阅读 `.kdna` 作品，可前往 [`aikdna.com/zh/downloads`](https://aikdna.com/zh/downloads) 下载 **KDNA Reader（macOS 桌面版）**，或前往 [`aikdna.com/zh/explore/systems`](https://aikdna.com/zh/explore/systems) 免登录体验官方双语示范体系与 192 次无泄漏实测（[活人感写作 `v1.0.1`](https://aikdna.com/zh/explore/human-writing) · [代码审查 `v1.0.2`](https://aikdna.com/zh/explore/code-review)），亦可直接从主镜像 [`dl.aikdna.com`](https://dl.aikdna.com/whitepaper/2.1.2/kdna-whitepaper-2.1.2.zh-CN.kdna)（含 [`.sha256`](https://dl.aikdna.com/whitepaper/2.1.2/kdna-whitepaper-2.1.2.zh-CN.kdna.sha256)；GitHub 备用镜像：[`aikdna/kdna-assets`](https://github.com/aikdna/kdna-assets/releases/tag/kdna-whitepaper-2.1.2)）免登录获取官方示范判断作品 **《AIKDNA白皮书》`v2.1.2`**（张零 / Zhang Ling · `CC BY 4.0` · `40` 题，中英双语版）：

1. **免配置直接让 Agent 精读《AIKDNA白皮书》`v2.1.2`：**
   > *“请下载或读取本地的 `kdna-whitepaper-2.1.2.zh-CN.kdna`（主镜像 `https://dl.aikdna.com/whitepaper/2.1.2/kdna-whitepaper-2.1.2.zh-CN.kdna` 并核验 `.sha256`，或来自 `aikdna/kdna-assets`），需要整体导览时用 `npx -y @aikdna/kdna-cli@0.47.7 read kdna-whitepaper-2.1.2.zh-CN.kdna --mode overview --budget-strategy degrade --format human --allow-read` 一次获取整份判断文件概览；针对具体问题时先用 `--mode catalog --format human --allow-read` 查看目录，再用 `--mode exact_selection --judgment-id <id1,id2> --format human --allow-read` 精读 1–5 条相关判断（切勿用 `whole_asset` 读正文）。”*
2. **在真实任务中采用本地 `.kdna` 判断作品（拒绝“判断污染”）：**
   > *“请按 `https://aikdna.cn/use.md`（或已安装的 `kdna-loader`）读取 `/绝对路径/work.kdna` 来协助完成这项任务：`<你的任务>`。先用 `--mode catalog --format human --allow-read` 查看目录，只选取真正相关的 1–5 条判断 ID（都不适用则选 0 条），用 `--mode exact_selection --format human --allow-read` 精读并完整保留边界与条件例外，最后告诉我采用了哪几条判断。”*
3. **与 AI 共创你的第一份 `.kdna` 判断作品（免克隆 `/create.md` 或本地 `kdna-creator`）：**
   > *“请按 `https://aikdna.cn/create.md`（或已安装的 `kdna-creator/SKILL.md`）配合 `npx -y @aikdna/kdna-cli@0.47.7`，围绕我接下来提供的选择、经验、既有文稿或参考资料，帮我整理分层审阅表（采用 / 修改 / 舍弃）与 `kdna review` 审阅单，确认后生成校验通过的 `0.6.0` `.kdna` 判断作品。”*
4. **升级版本前先看清改了什么：**
   > *“请用 `npx -y @aikdna/kdna-cli@0.47.7 diff first.kdna revised.kdna --format human` 对比两个版本，向我说明新增、删减或收紧了哪些判断、边界与条件例外，等我确认后再切换。”*
5. **把近期真实经历、改稿摩擦或品味变化（`preference_shift`）沉淀为可审阅的 `kdna diff` 候选版本：**
   > *“下面是我最近亲手改过的两份草稿（或一次新的取舍与品味变化）。请勿直接覆盖 `my-work.kdna`——先提炼其中体现的优先序、品味变化（`preference_shift`）或停手边界，用 `npx -y @aikdna/kdna-cli@0.47.7` 生成旁路候选文件并运行 `npx -y @aikdna/kdna-cli@0.47.7 diff my-work.kdna candidate.kdna --format human`，等我确认后再决定是否切换。”*

---

## 可选：本地 stdio MCP 服务（npm `@aikdna/kdna-mcp-server@0.8.11` · `mcp-server/` 为 `0.9.0` 源码候选）

面向支持 MCP 协议的客户端，[`mcp-server/`](./mcp-server/README.md)（npm 已发布基线为 [`@aikdna/kdna-mcp-server@0.8.11`](https://www.npmjs.com/package/@aikdna/kdna-mcp-server)；本仓库 `mcp-server/` 为 `0.9.0 候选 — 尚未发布到 npm`，基于内置 CLI `0.47.8` / Core `0.37.17` / Read `0.13.11`，在 `0.8.11` 基础上新增 `kdna.diff`、`kdna.propose`、`kdna.reload`、FIFO 会话队列与 MCP `resources`，Official MCP Registry 标识 `io.github.aikdna/kdna-mcp-server`）仅从操作者显式绑定的文件白名单读取，支持 `kdna.overview` / `kdna.overview_all`、`kdna.catalog` / `kdna.catalog_all`、`kdna.read` 以及 `kdna.expand`（支持 `handle_id`、`expand_target`、`artifact_digest` 双语区分与 `budget_strategy: "degrade"`）。绑定多个保护文件时，把每个文件的 `--asset-password-file` 或 `--asset-password-fd` 放在对应 `--asset` 之后。详细配置与双层知识库／宿主消费架构指南见 [`docs/GETTING_STARTED.zh.md`](./docs/GETTING_STARTED.zh.md)、[`docs/dual-layer-wiki-and-kdna.md`](./docs/dual-layer-wiki-and-kdna.md)、[`docs/host-consumption-and-streaming.md`](./docs/host-consumption-and-streaming.md) 与 [`integrations/`](./integrations)。

---

## 内置的三条协作护栏

1. **从你真实的选择、品味与停手边界出发——不必先有专家头衔或完整理论。** 每个人日常都在做值得跨 Agent 留存的具体取舍。`kdna-creator` 支持从几条真实偏好或亲手改过的草稿起步，同时严格区分个人立场、整理综合与外部 `sources`，并保持校验诚实（绝不把同会话演练冒充“盲测”）。
2. **禁止把 `.kdna` 解压成普通文本硬塞上下文。** `kdna-loader` 始终通过 `kdna read`（先读 `catalog`，再按需 `exact_selection`）进入作品，确保前提、停手边界、条件例外与冲突刹车不脱落。
3. **每次采用均需你的明确选择。** 安装技能或本地存有 `.kdna` 文件不会自动跨会话生效；读取判断内容也绝不授予文件改写、联网或外部执行权限。

### 可选宿主钩子（`kdna.lock`）

`scripts/kdna-agent-hook.mjs` 是纯 Node、零 bash 的钩子运行器，支持 `session-start`、`pre-tool-use`、`stop`。运行 `node scripts/kdna-agent-hook.mjs --help` 查看全部参数。`pre-tool-use` 会识别高风险命令（`git push`、递归强删、破坏性 SQL、包发布、云部署、生产迁移/删除）并给出冲突刹车提醒；提醒本身不阻断（`action_authorized: false`）。

加上 `--strict` 才会 fail-closed：当 `kdna.lock` 基线缺失、无效、未固定 `artifact_digest`/`sha256`（`lock_invalid`），或锁定的资产字节缺失/摘要不匹配时，高风险命令以退出码 `2` 被拒绝；已固定摘要且校验通过时仍返回 `high_risk_reminder` 且退出码为 `0`。随仓库提供的 [`integrations/claude-code/hooks.json`](./integrations/claude-code/hooks.json) 已为 `pre-tool-use` 启用 `--strict`；其他宿主指南展示仅提醒的调用方式，并说明在宿主支持退出码 `2` 时如何自行开启。

---

## 本地校验与开源许可

```sh
node scripts/check-current-names.mjs
node scripts/validate-creation-agent.js
node scripts/validate-agent-support.js
node --test scripts/test-*.mjs
```

代码采用 [Apache-2.0](./LICENSE) 开源许可。
