[English](README.md) | 简体中文

<p align="center">
  <img src="https://raw.githubusercontent.com/developerz-ai/ai-task-master/main/assets/logo.png" alt="AI Task Master" width="340">
</p>

<h1 align="center">AI Task Master (<code>aitm</code>)</h1>

> **自主任务编排器。输入一个目标，产出已合并的 PR。**

给 `aitm` 一句话，然后去忙别的，回来就能看到一摞已合并的 pull request。它基于 [Vercel AI SDK](https://ai-sdk.dev) 和 [OpenRouter](https://openrouter.ai)，在真实仓库上跑 Planner → Worker → Reviewer 循环，把工作以 PR 大小的提交交付出来，CI 把关和 review 评论处理都已内置。

> **灵感来自** [`developerz-ai/claude-task-master`](https://github.com/developerz-ai/claude-task-master)：思路相同（一个把工作一路推进到合并的 task-master），这里改用 Vercel AI SDK + OpenRouter 实现，不绑定特定服务商（provider），支持 MCP 客户端，功能面也小得多。

<div align="center">

[![AI-maintained](https://img.shields.io/badge/maintained%20by-developerz.ai-8a2be2.svg)](#ai-maintained)
[![npm: aitm](https://img.shields.io/npm/v/@developerz.ai/aitm.svg?label=%40developerz.ai%2Faitm)](https://www.npmjs.com/package/@developerz.ai/aitm)
[![npm: ai-claude-compat](https://img.shields.io/npm/v/@developerz.ai/ai-claude-compat.svg?label=%40developerz.ai%2Fai-claude-compat)](https://www.npmjs.com/package/@developerz.ai/ai-claude-compat)
[![CI](https://github.com/developerz-ai/ai-task-master/actions/workflows/ci.yml/badge.svg)](https://github.com/developerz-ai/ai-task-master/actions/workflows/ci.yml)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)](./packages/aitm/tsconfig.json)
[![Node](https://img.shields.io/badge/Node-≥20-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![Deno](https://img.shields.io/badge/Deno-≥2.0-000000?logo=deno&logoColor=white)](https://deno.com)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

</div>

---

## ✨ 为什么用 aitm？

编码 agent 擅长完成单个步骤，却很难连续几个小时不跑偏。`aitm` 补的就是这个缺口：

- 🧭 **Planner** 把目标拆成有先后顺序、每个对应一个 PR 的**任务组（task group）**。
- 🛠️ **Worker** 建分支、写代码、开 PR。
- 👀 **Reviewer** 推动 review 评论逐条解决，并推送修复。
- 🚀 **自动合并**：默认等 CI 变绿后再合并。
- 🧱 只需学**两条命令**（`aitm start`、`aitm merge-pr`），就这些。

不用一直盯着，不用往 prompt 里硬塞内容，也不用自己搭一套 agent 框架。

## ⚡ 安装

```bash
bun  install -g @developerz.ai/aitm                  # recommended for local dev
npm  install -g @developerz.ai/aitm                  # works the same
deno install -g -A -n aitm npm:@developerz.ai/aitm   # Deno 2
```

包名带 scope（`@developerz.ai/aitm`），装好后的命令仍然是 `aitm`。
用 bun 或 npm 安装时，`aitm` 跑在 Node 上，所以即使是用 bun 装的，`PATH` 里也必须有 Node ≥ 20。
用 deno 安装时，它跑在 Deno ≥ 2.0 上。

纯 ESM，发布在 npm 上，不锁定运行时。

## 🚀 快速上手

运行此代码块前请先启动 Bash，即使默认 shell 是 zsh 也一样。

```bash
read -rs -p "OpenRouter API key: " OPENROUTER_API_KEY; echo
export OPENROUTER_API_KEY
cd path/to/your/repo
aitm start "add JWT auth to /login" --max-prs 3
```

`aitm` 会把目标规划成最多 3 个 PR 大小的组，每组开一个分支，依次推进，逐个开 PR、盯 CI、处理 review 评论，最后**自动合并**。需要人工把关？

```bash
aitm start "migrate Mongo → Postgres" --no-automerge
# ... review the PR in your browser ...
aitm merge-pr
```

中途被打断了？`aitm resume` 会接着上次的运行继续。它从 `.ai-task-master/` 读取目标，所以不用重新输入（也就不会一不小心拿一个和原计划略有出入的目标去续跑）。`aitm --version` 可以查看当前是哪个版本。

## 🎯 使用场景

| 场景 | 输入什么 | aitm 做什么 |
| --- | --- | --- |
| 🔐 端到端加一个功能 | `aitm start "add password reset flow"` | 拆成 schema + 接口 + 邮件 + 测试，每块一个 PR |
| 🧹 跨多个文件重构 | `aitm start "rename Logger to Tracer everywhere" --max-prs 1` | 一个大范围的 PR，合并前跑完整测试 |
| 🐛 Bug 工单 → 修复 | `aitm start "$(gh issue view 412 --json title,body -q '.title + "\n\n" + .body')"` | 读取 issue，交付一个 PR，并关联回 issue |
| 🧪 提高测试覆盖率 | `aitm start "add tests for src/billing/* until 90% coverage" --max-sessions 20` | 反复迭代，直到达到覆盖率目标，或用完 session 上限 |
| 📚 整理文档 | `aitm start "document every public export in src/api"` | 每个包一个 PR，以 draft 形式开出供 review |
| ⬆️ 升级依赖 | `aitm start "bump zod to v4 and fix all type errors"` | 升版本、修错、跑测试、开 PR；遇到冲突会标为 `blocked` |

## 🧠 工作原理

```
                                   ┌───────────────┐
                                   │  CLAUDE.md /  │  (coding style for subagents)
                                   │   AGENTS.md   │
                                   └──────┬────────┘
                                          │
   goal ──▶ Planner ──▶ task groups ──▶ Orchestrator ──▶ Worker  ──▶  PR
                                              │             │           │
                                              │             └──▶  ✅ CI / 👀 Reviewer
                                              ▼                         │
                                          StateStore ◀──── auto-merge ◀─┘
```

- **Provider**：任何 OpenAI 兼容的接口，一个凭证就够。默认走 OpenRouter，也可以把 `baseURL` 指向 z.ai GLM、自建网关或其他服务商。不用 Anthropic SDK。详见 [🔀 Provider 与 profile](#-provider-与-profile)。
- **编码风格**：`aitm` 读取你仓库里的 `CLAUDE.md` 或 `AGENTS.md`，作为风格参考交给 subagent（子 agent）。
- **状态**：每次运行都持久化到 `.ai-task-master/`，崩溃后一条命令就能恢复。其中包括人能直接读的 `plan.md`（每个任务一个勾选框）和 `progress.md`（带时间戳的生命周期日志）。`aitm clean` 会清空它，从头开始。`aitm update` 会自更新到 npm 上的最新版（加 `--check` 只检查不更新；从不自动更新）。
- **只用一个 checkout**：各组在你的工作区里依次运行，分支名为 `aitm/<group>`，不用 worktree，也没有隐藏的副本。在一个组内，Worker 是唯一的负责人：小而内聚的任务它自己改；只有真正大的工作（文件很多、跨多个模块调试）才会分派给并行的叶子编辑器（leaf editor）。

### 📺 看懂控制台输出

每一行开头都标明是谁在说话、运行进行到了哪一步：

```text
[aitm group 2/5 pr-open 21:46:29] group g2: pushing and opening PR     ← cyan: the harness
[k3 worker g2 group 2/5 working 21:47:03] Using tool: bash → bun test  ← orange: a subagent
[k3 editor:auth.ts #2 g2 group 2/5 working 21:47:10] Using tool: …     ← a leaf editor (only on big fan-out work)
```

格式：`[<model> <subagent> <group> <state> <time>]`。**subagent 名称**显示为蓝色（可能是被路由到的专用 subagent 的名字、单纯的角色名，或者 `editor:<file>`；多个 editor 的文件名相同时会再加上 `#N`），**状态标签**（`group 2/5 working`）为品红色，末尾的**时间戳**为暗色。暗色的行是模型的推理过程。颜色只在 TTY 下启用（遵守 `NO_COLOR`）；同样的生命周期日志也会追加到 `.ai-task-master/progress.md`。

## 🧰 环境要求

| 要求 | 说明 |
| --- | --- |
| 🟢 JS 运行时 | Node ≥ 20（不管 `aitm` 是用 bun 还是 npm 装的），或 Deno ≥ 2.0。本地开发推荐 Bun。 |
| 🟣 `gh` CLI | 已针对目标仓库的 remote 完成认证 |
| 📝 Agent 配置 | 目标仓库根目录下有 `CLAUDE.md` 或 `AGENTS.md` |
| 🔑 凭证 | 环境变量 `OPENROUTER_API_KEY`，仅此而已。 |

> 💡 **遵循 Claude 约定的项目**：`aitm` 会自动把 `CLAUDE.md` 当作编码风格的来源。Provider 仍然是 OpenRouter，这个文件只用作风格参考。

## 🧩 两条命令的思路

`start` 和 `merge-pr` 是真正干活的两条命令；`resume` 用来继续被中断的 `start`。

- 🟢 开启自动合并（默认）：`start` 从头到尾跑完整个循环。
- 🟡 使用 `--no-automerge`：`start` 在每个 PR 开出后停下，你满意了再执行 `aitm merge-pr`。

其余所有事情，包括规划、任务分组、分支管理、重试、review 评论处理，都在这两条命令内部完成。

## 🚩 主要参数

| 参数 | 默认值 | 作用 |
| --- | --- | --- |
| `--max-prs N` | 5 | Planner 最多能产出的 PR 组数，硬上限。 |
| `--max-sessions N` | 不限 | 每次运行的 subagent session 数，硬上限。 |
| `--max-fix-attempts N` | 3 | 每个 PR 修 CI 的最多次数，超过后阻塞，等人来处理。避免在一个修不好的红色 PR 上无休止地重试。 |
| `--concurrency N` | 1 | 预留参数：会被接受并保存，但目前运行固定为 1（各组在同一个 checkout 里依次运行）。 |
| `--no-automerge` | 关 | 每个 PR 开出后停下；需要手动执行 `aitm merge-pr`。 |
| `--admin` | 关 | 通过 `gh pr merge --admin` 合并，绕过基础分支的保护规则（需要仓库管理员权限）。`aitm merge-pr` 也支持这个参数。 |
| `--allow-dirty` | 关 | 工作区有未提交的改动时也照样启动，这些改动会被丢弃。不加这个参数时，运行开始时工作区不干净会被拒绝，因为 aitm 会在 PR 组之间重置 checkout。 |
| `--style <path>` | `CLAUDE.md` / `AGENTS.md` | 替换交给 subagent 的编码风格文件。 |
| `--model <id>` | provider 默认 | 指定使用某个模型（例如 `anthropic/claude-opus-4.7`）。 |
| `--criteria <text>` | — | 追加到目标后面的验收标准。 |

> 💡 `--key value` 和 `--key=value` 两种写法都可以：`--max-prs=3` 与 `--max-prs 3` 效果相同。

#### 什么时候需要 `--admin`

CI 全绿不一定就能合并。如果基础分支要求**一个批准的 review**、一个这次运行满足不了的必需检查，或其他任何保护规则，`gh pr merge` 会被拒绝，并提示：

```
Pull request #NNN is not mergeable: the base branch policy prohibits the merge.
```

这时运行就会卡住：PR 已经完成、CI 也是绿的，却不允许合入。`--admin` 会越过这条规则直接合并，适合在你自己的仓库上无人值守地运行：

```sh
aitm start "…" --admin
aitm merge-pr --pr 42 --admin
```

它需要仓库管理员权限，而且是真正的强制越过：review 要求是被绕过了，而不是被满足了。如果在某个仓库里这些 review 本身就是目的，就别开它，手动合并。`--admin` 还会在 CI **超时**时直接进入 review 阶段，而不是阻塞；它不会跳过 CI，也不会忽略失败的检查，失败的检查照样会进入修复循环。

## ⚙️ 配置

用户级配置在 `~/.aitm.json`；项目级的覆盖配置在 `.ai-task-master/config.json`：

```bash
aitm config set models.smart anthropic/claude-opus-4.7
aitm config set models.coding anthropic/claude-sonnet-4.6
aitm config set models.fast    openai/gpt-5-mini
aitm config set autoMerge true --project
aitm config set llmStepTimeoutMs 900000   # per-step LLM deadline (default 15 min)
aitm config list
```

`llmStepTimeoutMs` 限制的是**单个** LLM 步骤（一次 provider 请求加上这一步的工具调用），而不是整次运行。这样，卡住的 provider 不会把无人值守的运行挂死，而耗时较长的多步 Worker 流程仍然能跑完。
它必须大于 bash 工具 600 秒的上限再加上一次慢速 high-effort 补全的耗时；最小值是 1000 ms。超时后该步骤会被中止，表现为一个 blocked/errored 的组（SDK 不会自动重试超时）。

完整的配置结构见 [`docs/config.md`](packages/aitm/docs/config.md)。

## 🔀 Provider 与 profile

`aitm` 只和**一个 OpenAI 兼容的接口**通信。默认是 [OpenRouter](https://openrouter.ai)；改掉 base URL 就能接入其他任何 OpenAI 兼容的服务商，比如 [z.ai](https://z.ai) 的 GLM coding plan、自建网关、OpenAI 等。一个凭证，不用 Anthropic SDK。唯一的硬性要求是支持 OpenAI 风格的 **function/tool calling**（OpenRouter、z.ai GLM 和 OpenAI 都支持）。

**Profile**（配置档）把 provider 的三要素（key + base URL + 各档位的模型）打包在一个名字下，一条命令就能切换整套 provider，用法和版本管理器一样（类似 `nvm use`）：

运行此代码块前请先启动 Bash，即使默认 shell 是 zsh 也一样。

```bash
# Enter each key at the hidden prompt; it is passed on stdin, not in arguments.
read -rs -p "OpenRouter API key: " API_KEY; echo
printf '%s' "$API_KEY" | aitm profile add openrouter --preset openrouter --api-key-stdin
unset API_KEY
read -rs -p "z.ai API key: " API_KEY; echo
printf '%s' "$API_KEY" | aitm profile add z.ai --preset zai --api-key-stdin
unset API_KEY

aitm profile use z.ai                  # switch the active provider…
aitm start "add a /healthz endpoint with a test" --max-prs 1   # …now running on z.ai GLM
aitm profile use openrouter            # …and back

aitm profile list                      # '*' marks the active profile; keys shown masked
```

密钥会保存在 `~/.aitm.json` 中，请限制该文件的访问权限。

> ✅ **已在 z.ai GLM 上端到端验证**：Planner/Worker/Reviewer 循环通过 GLM coding 接口（`https://api.z.ai/api/coding/paas/v4`），在 `glm-5.2` / `glm-5-turbo` 上运行。

更喜欢直接改 JSON？下面是同样的配置，写成普通 JSON：

```jsonc
// ~/.aitm.json
{
  "openrouterApiKey": "<your z.ai key>",
  "baseURL": "https://api.z.ai/api/coding/paas/v4",
  "models": { "generic": "glm-5.2", "smart": "glm-5.2", "coding": "glm-5.2", "fast": "glm-5-turbo" }
}
```

### Provider 路由与回退

OpenRouter 会通过多个上游服务商提供同一个模型 id，而它们在工具调用上的可靠性差别很大。有两个配置项（也可以按 profile 设置）用来控制路由，它们对应 OpenRouter 的 `provider` 控制项：

```bash
aitm config set providerRouting.requireParameters true          # only route to endpoints that support every request parameter
aitm config set providerRouting.order '["anthropic","openai"]'  # try these providers first
aitm config set providerRouting.sort throughput                 # or "price" / "latency"
aitm config set fallbackModels.coding '["anthropic/claude-opus-4.7","openai/gpt-5"]'  # fail over on a provider/model outage
```

每次 subagent 调用都带着工具定义（即 `submit` 约定），所以**推荐设置 `requireParameters: true`**：它能保证请求落到不会悄悄丢掉这些定义的接口上。代价是可选的服务商变少，提供方很少的模型可能因此无法路由。`providerRouting.{order, allowFallbacks, requireParameters, sort, only, ignore}` 都对应 OpenRouter 的 `provider` 块；`fallbackModels.<tier>` 会成为该能力档位的顶层 `models` 回退数组。**`amazon-bedrock` 始终被排除**（它不接受结构化输出参数），这条内置的排除规则无法移除。

完整说明见 [`docs/providers.md`](packages/aitm/docs/providers.md)；profile 命令参考见 [`docs/commands/profile.md`](packages/aitm/docs/commands/profile.md)。

## 🧪 在沙箱仓库上试一试

运行此代码块前请先启动 Bash，即使默认 shell 是 zsh 也一样。

```bash
# 1. Create a throwaway repo (private, with a first commit) and clone it
gh repo create aitm-scratch --private --add-readme --clone && cd aitm-scratch

# 2. Commit a tiny CLAUDE.md so subagents know the style
printf '# CLAUDE.md\n\n- TypeScript strict.\n- No comments unless necessary.\n' > CLAUDE.md
git add CLAUDE.md && git commit -m "docs: add CLAUDE.md" && git push

# 3. Set your key and go
read -rs -p "OpenRouter API key: " OPENROUTER_API_KEY; echo
export OPENROUTER_API_KEY
aitm start "add a /healthz endpoint with a test" --max-prs 1
```

会开出并合并一个 PR，总耗时几分钟。新仓库没有 CI，所以 `aitm` 确认没有需要等待的检查后就会合并；加上 workflow 的话，它会先等 CI 变绿。
试完用 `gh repo delete aitm-scratch` 删掉这个仓库。

## 📚 文档

| 主题 | 路径 |
| --- | --- |
| 🏗️ 架构 | [`docs/architecture.md`](packages/aitm/docs/architecture.md) |
| 🟢 `aitm start` | [`docs/commands/start.md`](packages/aitm/docs/commands/start.md) |
| 🟡 `aitm merge-pr` | [`docs/commands/merge-pr.md`](packages/aitm/docs/commands/merge-pr.md) |
| 🔀 `aitm profile` | [`docs/commands/profile.md`](packages/aitm/docs/commands/profile.md) |
| 🌐 Provider（OpenRouter / z.ai / 通用） | [`docs/providers.md`](packages/aitm/docs/providers.md) |
| ⚙️ 配置 | [`docs/config.md`](packages/aitm/docs/config.md) |
| 📝 Agent 配置检测 | [`docs/agent-config-detection.md`](packages/aitm/docs/agent-config-detection.md) |
| 🎨 编码风格 | [`docs/coding-style.md`](packages/aitm/docs/coding-style.md) |
| 🧱 任务组（PR） | [`docs/task-groups.md`](packages/aitm/docs/task-groups.md) |
| 🤝 Subagent | [`docs/subagents.md`](packages/aitm/docs/subagents.md) |
| 💾 状态 | [`docs/state.md`](packages/aitm/docs/state.md) |
| 🔐 认证 | [`docs/auth.md`](packages/aitm/docs/auth.md) |
| 🐙 GitHub 集成 | [`docs/github-integration.md`](packages/aitm/docs/github-integration.md) |
| 🏃 运行时 | [`docs/runtime.md`](packages/aitm/docs/runtime.md) |
| 📖 Vercel AI SDK 参考（分块） | [`docs/vendor/ai-sdk/index.md`](packages/aitm/docs/vendor/ai-sdk/index.md) |

## AI-maintained

**aitm 由 AI 维护**：由 [developerz.ai](https://developerz.ai) 负责，就像人类维护者照看一个开源项目那样。这个 bot 的策略提交在 [`.dz/maintainer/maintainer.yml`](.dz/maintainer/maintainer.yml) 里：

| 谁提交了什么 | 会怎么处理 |
|---|---|
| 你提的 issue | 进行分类；缺少复现步骤、预期结果、实际结果或版本时，会请你补充；如果 14 天内没有回应，就关闭 |
| 你提的 pull request | 进行 review（CodeRabbit 和 developerz.ai 的 reviewer），推动到全绿，必需检查和 review 都通过后合并 |
| Dependabot | 推动到全绿，必需检查和 review 都通过后合并 |
| 属于策略中非目标（non-goals）的请求（mailbox、把 aitm 做成 MCP server、loopback OAuth 重定向以外的入站 HTTP、容器、Anthropic SDK、保留旧代码路径） | 拒绝 |
| 外部对 CI、发版或 publish 自动化的改动（`.github/`、`PUBLISHING.md`） | 拒绝：发布到 npm 的流水线由成员维护 |

30 天没有动静的 issue 会先收到一条评论，然后被关闭。等待作者回应的 pull request 21 天后关闭。

发版跟着工作走，不按日历。每个工作日会检查一次：有没有需要发布的改动已经合并、却还没人发版。如果有，bot 会提一个发版请求；升版本号的 PR 和其他 PR 一样，检查和 review 通过后合并；发布 GitHub Release 会触发 `release.yml`，把两个包都发布到 npm（[PUBLISHING.md](PUBLISHING.md)）。bot 从不手动发布。

## 🤝 参与贡献

欢迎提 PR。代码规范写在 [`CLAUDE.md`](CLAUDE.md) 里：SOLID，每个模块只负责一件事，每个模块都配一个 `*.test.ts`，不用 `any`，不用默认导出，使用 conventional commits，源码里不用 emoji。

```bash
bin/setup   # bun install, then build the compat package a clean checkout lacks
bin/check   # the gate, the same steps CI runs: typecheck, lint, import cycles, unit + integration tests
```

`bin/check` 要求 `PATH` 里同时有 Bun 和 Node（CI 用的是 Node 22）。

## 📄 许可证

MIT。
