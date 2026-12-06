<p align="center">
  <img src="assets/logo.svg" alt="Context Inspector Logo" width="84" height="84" />
</p>

<h1 align="center">agy-context</h1>

<p align="center">
  <a href="README.md">English</a> · <strong>简体中文</strong> · <a href="README_ja.md">日本語</a>
</p>

<p align="center">
  <a href="https://github.com/tonylai111/agy-context/stargazers"><img src="https://img.shields.io/github/stars/tonylai111/agy-context?style=social" alt="GitHub stars" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg" alt="Node.js >= 18" />
  <img src="https://img.shields.io/badge/dependencies-0-success.svg" alt="Zero Dependencies" />
</p>

<p align="center">
  <strong>专为 <a href="https://antigravity.google/">Google Antigravity</a> 打造的上下文窗口、Prompt Cache 与 Token 洞察可视化面板。</strong>
</p>

![单会话上下文洞察主视图](docs/session-context.png)

---

## 为什么需要 `agy-context`？

长对话 Coding 会话往往是**静默劣化**的：一次没留神的超长 `run_command` 日志、或者某轮突然触发的 Prompt Cache 失效，都会在聊天界面毫无察觉的情况下，让响应延迟翻倍、Token 消耗飙升，甚至触发有损自动压缩。

**`agy-context` 直接把 Antigravity 本地会话日志变成一张实时 X 光透视图**，让你随时看清**窗口里装了什么、为什么突然变慢、以及什么时候该主动 `/compact`**。

| 你的真实痛点 | `agy-context` 如何解决 | 带来的直接收益 |
| --- | --- | --- |
| **「为什么聊着聊着突然变慢、变贵了？」** | 逐轮计算真实 **Prompt Cache 命中率**（`cache_read / total_input`），自动标出 **`⚠ Cache Drop`** 断崖。 | 第一时间定位缓存失效的准确轮次，不再盲猜 TTFT 为什么暴涨 5 倍。 |
| **「到底是谁吃掉了我 150k+ 的上下文窗口？」** | 提供 **6 色上下文构成条** + **工具输出体积 Top 12 排行**，按估算 Token 体积降序排列。 | 2 秒钟揪出撑爆窗口的那次 `read_file` 或 `run_command` 输出。 |
| **「Antigravity 是不是偷偷帮我压缩了历史？」** | 在**逐轮演变曲线**上自动标记 **`✂ Compacted`** 压缩点，并在超过 150k 时给出 `/compact` 提示。 | 抢在被动自动压缩之前主动整理上下文，守住输出质量。 |
| **「最近这么多会话，哪几个最重、最浪费缓存？」** | 内置**跨会话全局总览 Dashboard**，汇总近 7 天趋势与可搜索的多模型会话卡片。 | 一眼复盘一周的上下文消耗习惯，点击任意卡片直接下钻。 |
| **「装监控插件会不会拖慢环境或泄露代码？」** | 纯 **Node.js 内置模块 + 单文件 HTML MCP App**，零 `npm` 依赖、零运行时钩子、100% 本地只读。 | 秒装即用、零性能损耗，所有日志绝不离开你的电脑。 |

---

## 10 秒安装

### 方式一：通过 Antigravity CLI 一键安装（推荐）
```bash
agy plugin install https://github.com/tonylai111/agy-context
```

### 方式二：手动克隆到本地插件目录
```bash
git clone https://github.com/tonylai111/agy-context.git ~/.gemini/config/plugins/agy-context
```

无需构建、无需 `npm install`。环境要求：**Node.js ≥ 18** 与 Google Antigravity（桌面端 v2.34+ 支持交互式 MCP App 面板，亦兼容 Antigravity CLI）。

---

## 如何使用

三个入口，同一套实时洞察——看清 Agent 带着什么上下文、怎么涨起来的、以及哪些工具最费 Token：

| 入口位置 | 你能获得什么 |
| --- | --- |
| **右侧辅助边栏**（`+` → **Context Inspector**） | 常驻在聊天框旁边，边写代码边盯住窗口占用、缓存命中与大体积工具输出。 |
| **左侧全局导航栏**（**Context Inspector**） | 宽屏全视图模式，适合深度逐轮复盘与跨会话全局总览。 |
| **聊天框直接提问**（内置 `context-inspector` Skill） | 直接说自然语言即可唤起，例如：*「打开 Context Inspector」*、*「看看哪些工具输出最占上下文」*、*「检查一下缓存命中率」*。 |

---

## ⚡ v0.3.0：10 倍省 Token / 省成本闭环套件

看得见只是第一步，真正省下来才是硬道理。`v0.3.0` 基于 Antigravity 原生 Hooks、Rules 与 MCP 工具构建了 **4 层乘法优化闭环**（依然 **零 npm 依赖、零网络代理劫持**）：

| 优化层 | 核心机制 | 解决什么浪费 |
| --- | --- | --- |
| **1. 源头节流** | `rules/token-diet.md` + `PreToolUse`（`hooks/read-guard.mjs`） | 合并并行调用减少轮次 $N$；对精确重复 `read_file` 与高水位（`>120k`）主会话直接读图给出非阻塞提醒；引导重探索与批量审计分流给 `flash` 子代理。 |
| **2. 零消耗水位预警** | `PostInvocation`（`hooks/context-guard.mjs`） | 使用官方 `user_markdown` 在聊天流渲染**不占模型 Token** 的分级提醒（`150k` 甜点、`220k` 高危、或空闲超 5 分钟缓存已过期时的“零缓存损失压缩窗口”），同档只提醒一次，压缩后自动重置。 |
| **3. 无损历史回溯** | `search_session_history` MCP 工具（`server/history-search.mjs`） | 直接检索本地 `transcript_full.jsonl` 中压缩前的完整原文（输出严格封顶 `<=4 KB`），让你放心在 `150k` 提前 `/compact`，细节随时秒捞回。 |
| **4. 归因与经济学面板** | `server/parser.mjs` + `ui/app.html`（含成本、耗时、报错与 `Live 5s`） | 自动归因每次 `⚠ Cache Drop`（`TTL Idle`、`Model Switch`、`Post-Compact`、`Prefix/Media Spike`），并统计 **Compaction Economics（压缩省下的 Token 与费用）**。 |

### 真实会话基准实测（59 个本机真实会话 · `170.57M` 输入 Token）
对 10 个超长会话（峰值 `>=120k`）回放对照，已严格扣除摘要生成开销与压缩后首轮 0% 缓存冷启动惩罚：
- **仅 `150k` 水位压缩**：平均省 **41.2% 输入 Token**、净省 **27.4% 费用**（8 赚 **0 亏**；180 轮超长会话最高省 **60.1% Token / 51.3% 费用**）。
- **四层乘法叠加**（源头节流 × `150k` 水位 × 缓存护盾 × `flash` 子代理分流）：可实现 **4–6 倍原始输入 Token 压缩** 与 **约 10 倍等效账单压缩**。运行 `node scripts/benchmark-10x.mjs` 可一键复现全部属性测试。

---

## 📊 单会话视图 — 缓存视角与工具体积排行

在 **Session Context** 视图中实时诊断当前或任意历史会话的窗口压力与缓存健康度：

![单会话视图 — 缓存视角与工具体积排行](docs/session-context.png)

| 卡片模块 | 回答用户什么问题 |
| --- | --- |
| **核心 KPI 栏** | *现在窗口有多满？Prompt Cache 生效了吗？* 展示精确的 `已用 / 上限` 占用率、最新与累计平均缓存命中率、调用轮次/总步骤数、累计输出 Token，并在顶部给出 `✂ Compacted`、`⚠ Cache Drop`、`Consider /compact` 状态徽章。 |
| **Context Composition（六色构成条）** | *Token 到底花在哪了？* 拆分为 **Base Prompt & Tools（基础提示/工具定义）**、**Tool Results（工具返回）**、**Assistant（模型输出）**、**System / Hooks**、**User Messages** 与 **Free Window（剩余窗口）**。 |
| **Turn-by-Turn Evolution（逐轮演变曲线）** | *上下文是怎么涨起来的？在哪一轮出了问题？* 每根柱条代表一次模型调用（绿色 = Cache Read，蓝色 = 新输入），点击任意柱条即可在下方详情条查看该轮精确 Token 与调用的工具列表。 |
| **Top Tool Outputs（工具体积排行）** | *具体是哪几次工具调用撑爆了窗口？* 列出体积最大的前 12 次工具返回，附带占比进度条、步骤号、估算 Token、字符数与内容预览。 |

---

## 🔬 构成视角与可筛选事件流

切换至 **Context Limit**、**Composition View** 与 **Event Stream**，看清距离模型上限还有多少余量并下钻每一步细节：

![单会话视图 — 构成视角与事件流](docs/session-composition.png)

- **Current Context / Context Limit 切换**：在「占当前上下文比例」与「占模型窗口上限比例（含剩余可用窗口）」之间一键切换。
- **Composition View（构成视角）**：按轮次堆叠展示各类别的体积演变，一眼看出什么时候工具输出反超了对话正文。
- **Event Stream（事件流）**：浏览最近 80 步记录，支持按 `All / user / system / assistant / tools` 分类筛选，点击任意一行展开完整预览。

---

## 🗂️ 全局总览 Dashboard — 跨会话洞察

点击顶部的 **Overview Dashboard**，俯瞰最近所有 Antigravity 会话的整体表现：

![跨会话全局总览 Dashboard](docs/overview-dashboard.png)

| 模块 | 回答用户什么问题 |
| --- | --- |
| **跨会话 KPI 栏** | *我最近整体用得有多重？* 统计扫描会话数、累计模型调用轮次、加权缓存命中率，并提供可一键跳转的 **Heaviest Session（最重会话）** 卡片。 |
| **近 7 天上下文与缓存趋势** | *这周每天的上下文量与缓存效率走势如何？* 并列对比每日总上下文量与缓存读取量，并在柱顶标注当日活跃会话数。 |
| **可搜索会话卡片** | *想看哪次历史会话？* 支持按标题、模型（`claude-sonnet-4`、`gemini-2.5-pro`、`gpt-5` 等）或会话 ID 实时过滤，点击卡片直接跳入该会话的详细洞察。 |

---

## 统计口径与实现原理

`agy-context` 启动一个极轻量的零依赖本地 stdio MCP Server（`server/mcp-server.mjs`），以**只读方式**解析本地 Antigravity 日志：

```text
~/.gemini/{antigravity,antigravity-cli,antigravity-ide}/brain/<conversation-id>/.system_generated/logs/
```

- **真实窗口占用**：在 `PLANNER_RESPONSE` 步骤中，Antigravity 将未命中缓存的新输入记为 `input_tokens`，命中缓存的部分记为 `cache_read_tokens`。因此真实上下文占用为 `totalInput = input_tokens + cache_read_tokens`，Prompt Cache 命中率为 `cache_read_tokens / totalInput`。
- **严格守恒归一化**：各类可见步骤占比采用最大余数法归一化，严格保证单会话与每一轮演变快照均满足 `sum(breakdown) === totalInput`。
- **零侵入、零上传**：绝不修改原始日志，不拦截运行时请求，也不向任何外部服务器发送数据。

---

## 致谢与协议

- 视觉交互灵感来自 DeepSeek Harness 的优秀插件 [bowenliang123/dsh-context](https://github.com/bowenliang123/dsh-context)。
- 本项目基于 [MIT License](LICENSE) 开源。
