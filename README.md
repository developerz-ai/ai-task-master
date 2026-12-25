<p align="center">
  <img src="https://raw.githubusercontent.com/developerz-ai/ai-task-master/main/assets/logo.png" alt="AI Task Master" width="340">
</p>

<h1 align="center">AI Task Master (<code>aitm</code>)</h1>

> **Autonomous task orchestrator. Goal in, merged PRs out.**

Give `aitm` a sentence, walk away, come back to a stack of merged pull requests. It runs a Planner → Worker → Reviewer loop against a real repo using the [Vercel AI SDK](https://ai-sdk.dev) and [OpenRouter](https://openrouter.ai), and ships the work as PR-sized commits with CI gating and review-comment handling baked in.

> **Inspired by** [`developerz-ai/claude-task-master`](https://github.com/developerz-ai/claude-task-master): same idea (a task-master that drives the work to merge), built here on the Vercel AI SDK + OpenRouter, provider-agnostic, with MCP client support and a much smaller surface area.

<div align="center">

[![AI-maintained](https://img.shields.io/badge/maintained%20by-developerz.ai-8a2be2.svg)](#ai-maintained)
[![npm: aitm](https://img.shields.io/npm/v/@developerz.ai/aitm.svg?label=%40developerz.ai%2Faitm)](https://www.npmjs.com/package/@developerz.ai/aitm)
[![npm: ai-claude-compat](https://img.shields.io/npm/v/@developerz.ai/ai-claude-compat.svg?label=%40developerz.ai%2Fai-claude-compat)](https://www.npmjs.com/package/@developerz.ai/ai-claude-compat)
[![CI](https://github.com/developerz-ai/ai-task-master/actions/workflows/ci.yml/badge.svg)](https://github.com/developerz-ai/ai-task-master/actions/workflows/ci.yml)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)](./packages/aitm/tsconfig.json)
[![Node](https://img.shields.io/badge/Node-≥22-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![Deno](https://img.shields.io/badge/Deno-≥2.0-000000?logo=deno&logoColor=white)](https://deno.com)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

English | [简体中文](README.zh-CN.md)

</div>

---

## ✨ Why aitm?

Coding agents are great at single steps, terrible at staying on task across hours. `aitm` closes that gap:

- 🧭 **Planner** splits a goal into ordered, PR-sized **task groups**.
- 🛠️ **Worker** branches, codes, and opens the PR.
- 👀 **Reviewer** drives review-comment resolution and pushes fixes.
- 🚀 **Auto-merge** waits for CI green, then merges — by default.
- 🧱 **Two commands** to learn (`aitm start`, `aitm merge-pr`). That's it.

No babysitting. No prompt-stuffing. No bespoke agent framework.

## ⚡ Install

```bash
bun  install -g @developerz.ai/aitm                  # recommended for local dev
npm  install -g @developerz.ai/aitm                  # works the same
deno install -g -A -n aitm npm:@developerz.ai/aitm   # Deno 2
```

The package is scoped (`@developerz.ai/aitm`); the installed command is still `aitm`.
Installed with bun or npm, `aitm` runs on Node, so Node ≥ 22 must be on your `PATH` even when bun
did the install. Installed with deno, it runs on Deno ≥ 2.0.

Plain ESM, published to npm. No runtime lock-in.

## 🚀 Quickstart

Start Bash before running this block, including when your default shell is zsh.

```bash
read -rs -p "OpenRouter API key: " OPENROUTER_API_KEY; echo
export OPENROUTER_API_KEY
cd path/to/your/repo
aitm start "add JWT auth to /login" --max-prs 3
```

`aitm` plans the goal into up to 3 PR-sized groups, opens a branch per group, works through them sequentially, opens each PR, watches CI, addresses review comments, and **auto-merges**. Need a human gate?

```bash
aitm start "migrate Mongo → Postgres" --no-automerge
# ... review the PR in your browser ...
aitm merge-pr
```

Interrupted? `aitm resume` picks the run back up — it reads the goal from `.ai-task-master/`, so you never retype it (and never accidentally resume onto a slightly different goal than the plan was built for). `aitm --version` tells you which build you're on.

## 🎯 Use cases

| Scenario | What you type | What aitm does |
| --- | --- | --- |
| 🔐 Add a feature end-to-end | `aitm start "add password reset flow"` | Splits into schema + endpoint + email + tests, one PR per slice |
| 🧹 Refactor across many files | `aitm start "rename Logger to Tracer everywhere" --max-prs 1` | Single sweeping PR, full test pass before merge |
| 🐛 Bug ticket → fix | `aitm start "$(gh issue view 412 --json title,body -q '.title + "\n\n" + .body')"` | Reads the issue, ships a PR, links it back |
| 🧪 Raise coverage | `aitm start "add tests for src/billing/* until 90% coverage" --max-sessions 20` | Iterates until coverage target hits, or sessions cap is reached |
| 📚 Docs sweep | `aitm start "document every public export in src/api"` | One PR per package, opens drafts for review |
| ⬆️ Dependency upgrade | `aitm start "bump zod to v4 and fix all type errors"` | Bumps, fixes, runs tests, opens PR; conflicts surface as `blocked` |

## 🧠 How it works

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

- **Provider**: any OpenAI-compatible endpoint through one credential — OpenRouter by default, or point `baseURL` at z.ai GLM, a self-hosted gateway, or another provider. No Anthropic SDK. See [🔀 Providers & profiles](#-providers--profiles).
- **Coding style**: `aitm` reads your repo's `CLAUDE.md` or `AGENTS.md` and feeds it to subagents as a style signal.
- **State**: every run persists to `.ai-task-master/` so resume-after-crash is one command — including a human-readable `plan.md` (per-task checkboxes) and `progress.md` (timestamped lifecycle log). `aitm clean` wipes it for a fresh start. `aitm update` self-updates to the latest npm release (`--check` to only check; never automatic).
- **One checkout**: groups run sequentially in your working tree on `aitm/<group>` branches — no worktrees, no hidden copies. Within a group, the Worker is the single owner: it edits small/cohesive tasks itself, and only fans out parallel leaf editors for genuinely large work (many files, multi-area debugging).

### 📺 Reading the console stream

Every line is prefixed with who is talking and where the run is:

```text
[aitm group 2/5 pr-open 21:46:29] group g2: pushing and opening PR     ← cyan: the harness
[k3 worker g2 group 2/5 working 21:47:03] Using tool: bash → bun test  ← orange: a subagent
[k3 editor:auth.ts #2 g2 group 2/5 working 21:47:10] Using tool: …     ← a leaf editor (only on big fan-out work)
```

Anatomy: `[<model> <subagent> <group> <state> <time>]` — the **subagent name** renders blue
(a routed specialist's name, the bare role, or `editor:<file>` with `#N` when several editors
share a basename), the **state tag** (`group 2/5 working`) magenta, and the **timestamp** dim at
the end. Dim lines are the model's reasoning. Colors are TTY-gated (`NO_COLOR` respected); the
same lifecycle lines are also appended to `.ai-task-master/progress.md`.

## 🧰 Requirements

| Requirement | Note |
| --- | --- |
| 🟢 JS runtime | Node ≥ 22 (whether bun or npm installed `aitm`), or Deno ≥ 2.0. Bun preferred for local dev. |
| 🟣 `gh` CLI | authenticated against the target repo's remote |
| 📝 Agent config | `CLAUDE.md` or `AGENTS.md` at the target repo root |
| 🔑 Credentials | `OPENROUTER_API_KEY` env. That's it. |

> 💡 **Claude-conventioned projects**: `aitm` will pick up `CLAUDE.md` as its coding-style source automatically. The provider is still OpenRouter — the file is only a style signal.

## 🧩 Two-command philosophy

`start` and `merge-pr` are the commands that do the work; `resume` continues an interrupted `start`.

- 🟢 With automerge on (default): `start` runs the whole loop end-to-end.
- 🟡 With `--no-automerge`: `start` stops after each PR opens; you call `aitm merge-pr` once you're happy.

Everything else — planning, task grouping, branch management, retries, review-comment handling — happens inside those two calls.

## 🚩 Key flags

| Flag | Default | Effect |
| --- | --- | --- |
| `--max-prs N` | 5 | Hard cap on PR groups Planner may emit. |
| `--max-sessions N` | unlimited | Hard cap on subagent sessions per run. |
| `--max-fix-attempts N` | 3 | Cap on CI-fix passes per PR before it blocks for a human. Bounds the retry loop on an unfixable red PR. |
| `--concurrency N` | 1 | Reserved: accepted and persisted, but runs are currently pinned to 1 (groups run sequentially in the single checkout). |
| `--no-automerge` | off | Stop after each PR opens; require manual `aitm merge-pr`. |
| `--admin` | off | Merge via `gh pr merge --admin` to override base-branch protection (requires repo-admin rights). Also accepted by `aitm merge-pr`. |
| `--allow-dirty` | off | Start even though the working tree has uncommitted changes — they are discarded. Without it, a dirty tree at run start is refused, since aitm resets the checkout between PR groups. |
| `--style <path>` | `CLAUDE.md` / `AGENTS.md` | Override the coding-style file fed to subagents. |
| `--model <id>` | provider default | Pin the model (e.g. `anthropic/claude-opus-4.7`). |
| `--criteria <text>` | — | Acceptance criteria appended to the goal. |

> 💡 Both `--key value` and `--key=value` forms are accepted: `--max-prs=3` works the same as `--max-prs 3`.

#### When you need `--admin`

Green CI is not always enough to merge. If the base branch requires **an approving review**, a required check the run can't satisfy, or any other protection rule, `gh pr merge` is refused with:

```
Pull request #NNN is not mergeable: the base branch policy prohibits the merge.
```

The run then blocks with a finished, green PR it isn't allowed to land. `--admin` merges past the rule — what you want for an unattended run on a repo you own:

```sh
aitm start "…" --admin
aitm merge-pr --pr 42 --admin
```

It needs repo-admin rights and it is a real override: the review requirement is bypassed, not satisfied. On a repo where those reviews are the point, leave it off and merge by hand. `--admin` also advances a CI **timeout** to the review stage instead of blocking; it does not skip CI or ignore failing checks — those still route to the fix loop.

## ⚙️ Configuration

User config lives at `~/.aitm.json`; per-project overrides at `.ai-task-master/config.json`:

```bash
aitm config set models.smart anthropic/claude-opus-4.7
aitm config set models.coding anthropic/claude-sonnet-4.6
aitm config set models.fast    openai/gpt-5-mini
aitm config set autoMerge true --project
aitm config set llmStepTimeoutMs 900000   # per-step LLM deadline (default 15 min)
aitm config list
```

`llmStepTimeoutMs` bounds a **single** LLM step — one provider request plus that step's tool calls
— not the whole run, so a stalled provider can't hang an unattended run while long multi-step Worker
passes still run to completion. It must clear the bash tool's 600 s ceiling plus a slow high-effort
completion; the floor is 1000 ms. On expiry the step is aborted and surfaces as a blocked/errored
group (the SDK does not auto-retry a timeout).

See [`docs/config.md`](packages/aitm/docs/config.md) for the full schema.

## 🔀 Providers & profiles

`aitm` talks to **one OpenAI-compatible endpoint**. The default is [OpenRouter](https://openrouter.ai); override the base URL to run against any other OpenAI-compatible provider — [z.ai](https://z.ai)'s GLM coding plan, a self-hosted gateway, OpenAI, … One credential, no Anthropic SDK. The only hard requirement is OpenAI-style **function/tool calling** (OpenRouter, z.ai GLM, and OpenAI all support it).

**Profiles** bundle the provider triple (key + base URL + per-tier models) under a name, so you switch the whole provider in one command — version-manager style (think `nvm use`):

Start Bash before running this block, including when your default shell is zsh.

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

Keys are stored in `~/.aitm.json`; restrict access to that file.

> ✅ **Verified end-to-end against z.ai GLM** — the Planner/Worker/Reviewer loop runs on `glm-5.2` / `glm-5-turbo` through the GLM coding endpoint (`https://api.z.ai/api/coding/paas/v4`).

Prefer editing JSON? The same thing as plain config:

```jsonc
// ~/.aitm.json
{
  "openrouterApiKey": "<your z.ai key>",
  "baseURL": "https://api.z.ai/api/coding/paas/v4",
  "models": { "generic": "glm-5.2", "smart": "glm-5.2", "coding": "glm-5.2", "fast": "glm-5-turbo" }
}
```

### Provider routing & fallback

OpenRouter serves the same model id through multiple upstream providers, and they differ sharply in tool-calling reliability. Two config keys (also settable per profile) steer the routing — mapped onto OpenRouter's `provider` controls:

```bash
aitm config set providerRouting.requireParameters true          # only route to endpoints that support every request parameter
aitm config set providerRouting.order '["anthropic","openai"]'  # try these providers first
aitm config set providerRouting.sort throughput                 # or "price" / "latency"
aitm config set fallbackModels.coding '["anthropic/claude-opus-4.7","openai/gpt-5"]'  # fail over on a provider/model outage
```

Every subagent call carries tool definitions (the `submit` contract), so **`requireParameters: true` is recommended** — it guarantees the request lands on an endpoint that won't silently drop them. The caveat: it narrows the provider pool and can make a thinly-served model unroutable. `providerRouting.{order, allowFallbacks, requireParameters, sort, only, ignore}` all map to the OpenRouter `provider` block; `fallbackModels.<tier>` becomes the top-level `models` fallback array for that capability. **`amazon-bedrock` is always excluded** (it rejects the structured-output parameter) — this built-in ignore can't be removed.

Full walkthrough in [`docs/providers.md`](packages/aitm/docs/providers.md); profile command reference in [`docs/commands/profile.md`](packages/aitm/docs/commands/profile.md).

## 🧪 Try it on a sandbox repo

Start Bash before running this block, including when your default shell is zsh.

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

A single PR opens and merges. Total wall-clock: a few minutes. A new repository has no CI, so `aitm`
merges once it has confirmed there are no checks to wait for; add a workflow and it waits for green
first. Delete the repository afterwards with `gh repo delete aitm-scratch`.

## 📚 Docs

| Topic | Path |
| --- | --- |
| 🏗️ Architecture | [`docs/architecture.md`](packages/aitm/docs/architecture.md) |
| 🟢 `aitm start` | [`docs/commands/start.md`](packages/aitm/docs/commands/start.md) |
| 🟡 `aitm merge-pr` | [`docs/commands/merge-pr.md`](packages/aitm/docs/commands/merge-pr.md) |
| 🔀 `aitm profile` | [`docs/commands/profile.md`](packages/aitm/docs/commands/profile.md) |
| 🌐 Providers (OpenRouter / z.ai / generic) | [`docs/providers.md`](packages/aitm/docs/providers.md) |
| ⚙️ Config | [`docs/config.md`](packages/aitm/docs/config.md) |
| 📝 Agent config detection | [`docs/agent-config-detection.md`](packages/aitm/docs/agent-config-detection.md) |
| 🎨 Coding style | [`docs/coding-style.md`](packages/aitm/docs/coding-style.md) |
| 🧱 Task groups (PRs) | [`docs/task-groups.md`](packages/aitm/docs/task-groups.md) |
| 🤝 Subagents | [`docs/subagents.md`](packages/aitm/docs/subagents.md) |
| 💾 State | [`docs/state.md`](packages/aitm/docs/state.md) |
| 🔐 Auth | [`docs/auth.md`](packages/aitm/docs/auth.md) |
| 🐙 GitHub integration | [`docs/github-integration.md`](packages/aitm/docs/github-integration.md) |
| 🏃 Runtime | [`docs/runtime.md`](packages/aitm/docs/runtime.md) |
| 📖 Vercel AI SDK reference (chunked) | [`docs/vendor/ai-sdk/index.md`](packages/aitm/docs/vendor/ai-sdk/index.md) |

## AI-maintained

**aitm is maintained by AI**: by [developerz.ai](https://developerz.ai), the way a human maintainer looks after an open-source project. The bot's policy is committed in [`.dz/maintainer/maintainer.yml`](.dz/maintainer/maintainer.yml):

| Who opens it | What happens |
|---|---|
| you, an issue | triaged; asked for steps, expected, actual and version when they are missing; closed if that request goes unanswered for 14 days |
| you, a pull request | reviewed (CodeRabbit and the developerz.ai reviewer), merged by a maintainer once its required checks pass and every comment is resolved |
| Dependabot | driven to green, merged once its required checks and review pass |
| a request in the policy's non-goals (a mailbox, aitm as an MCP server, inbound HTTP beyond loopback OAuth redirects, containers, an Anthropic SDK, a legacy path kept alive) | declined |
| an outside change to CI, release or publish automation (`.github/`, `PUBLISHING.md`) | declined: members maintain the pipeline that publishes to npm |

An issue with no activity for 30 days gets a comment, then is closed. A pull request waiting on its author closes after 21 days.

Releases follow the work, not a calendar. A weekday checkup asks whether a shipping change has merged and nobody has released it. When one has, the bot files a release request; the version-bump PR merges like any other once its checks and review pass, and publishing the GitHub Release runs `release.yml`, which publishes both packages to npm ([PUBLISHING.md](PUBLISHING.md)). The bot never publishes by hand.

## 🤝 Contributing

PRs welcome. House style is in [`CLAUDE.md`](CLAUDE.md): SOLID, one responsibility per module, every module ships with a paired `*.test.ts`, no `any`, no default exports, conventional commits, no emoji in source.

```bash
bin/setup   # bun install, then build the compat package a clean checkout lacks
bin/check   # the gate, the same steps CI runs: typecheck, lint, import cycles, unit + integration tests
```

`bin/check` needs both Bun and Node on your `PATH` (CI uses Node 22).

## 📄 License

MIT.
