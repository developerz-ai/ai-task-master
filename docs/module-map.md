# Module map

Moved out of the root `CLAUDE.md`, which says when to read it.

## Module map — `packages/aitm/src/`, 24 dirs
| Dir | Responsibility |
| --- | --- |
| `agent-config/` | Find `CLAUDE.md`/`AGENTS.md` in a target repo, return a coding-style payload (+ optional LLM style digest) |
| `ai-sdk/` | AI SDK compatibility shims: structural probes that survive SDK type changes (e.g. the shared `parseAsync` check) |
| `benchmark/` | Scenario definitions and result comparison for the `aitm benchmark` dev tool |
| `cli/` | Arg parsing, dispatch, exit codes, presentation formatting (`format.ts`, `help.ts`, `model-banner.ts`) |
| `compaction/` | Shrink an over-budget subagent transcript (prune → summarize → hard-truncate) to fit the model's context |
| `composition/` | Leaf types shared across the cli↔loop boundary (`RunLoopInput`/`RunMergeFlowInput`), no runtime logic |
| `config/` | Load/write/merge `~/.aitm.json` + project + env + CLI layers; profiles; provider presets |
| `credentials/` | Read `OPENROUTER_API_KEY`, resolve model params, return a configured AI SDK model handle |
| `domain/` | Shared leaf domain types (`Task`, `PrGroup`, `Role`, `WorkerDelivery`, …) with no other module's logic |
| `fs/` | Atomic file writes (temp + fsync + rename) |
| `github/` | Thin wrapper over `gh` CLI for PR, CI status, review-thread pagination, check tolerance |
| `logger/` | Structured logs to stderr, plain status to stdout; secret scrubbing/redaction at every output channel |
| `loop/` | Drives Planner/Worker/Reviewer group-by-group through the plan; CI-fix, conflict resolution, merge flow |
| `mcp/` | MCP client: connect to configured servers, expose their tools, OAuth for remote servers |
| `observability/` | Heartbeat, step-progress rendering, usage tracking, error reporting (Sentry) |
| `openrouter/` | OpenRouter catalog client, model-limits lookup/reference-catalog fallback, server-side tools |
| `orchestrator/` | Commit/PR composition (`finalizeCommit`, `openPr`, PR body) — the `WorkLoopOrchestrator` port |
| `plan/` | Plan schema, markdown render/parse, plan-graph validation, acceptance criteria |
| `serialization/` | Cycle-safe `safeStringify` shared by logger and compactor |
| `state/` | Persist run state, plan, PR groups, transcripts, run lock, PR-context cache; schema migrations |
| `subagents/` | Planner/Worker/Reviewer/scout implementations, bash/editor/explore/memory tool factories |
| `testing/` | Test-only support (`makeTempRepo`, …) consumed exclusively by `*.test.ts` files |
| `tools/` | Model-facing tools: `datetime`, `web-fetch`, `fetch-html`, `web-search`, `github` thread tool |
| `workspace/` | Git plumbing: checkout, dirty-tree guard, branch naming/cleanup, task-commit markers |

`fs/atomic-write.ts` duplicates `ai-claude-compat/src/atomic-write.ts` (same shape, two packages) — known, tracked, low-priority; don't fix it by importing across the package boundary without an explicit task; eventual direction is re-exporting one from the other, not yet done.
