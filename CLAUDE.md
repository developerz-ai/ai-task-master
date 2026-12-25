# CLAUDE.md

Instructions for Claude when editing `aitm` source. Not for end users.

## Non-negotiables (MUST / NEVER)
- **NEVER** add `bun test` to CI — Bun's `node:test` shim mis-handles this suite across files (oven-sh/bun#5090); the `node` + `integration` jobs are the authoritative runners.
- **NEVER** use an Anthropic SDK — inference is **OpenRouter** (OpenAI-compatible) only; `Credentials` reads `OPENROUTER_API_KEY` from env; no OAuth, no `~/.claude/.credentials.json`.
- **NEVER** expose `aitm` itself as an MCP server — it is **only an MCP client** (consumes external servers' tools via `mcpServers` in config).
- **NEVER** keep a superseded design alive behind a flag, optional field, fallback branch, or rename alias — delete it; a failure's safety net is "do less", never "run the thing we just rejected" (two data-only exceptions under House style).
- **NEVER** ship `Bun.file` / `Bun.$` / `Bun.spawn` in production code — portability bug (fine in dev scripts and tests gated behind `if (process.versions.bun)`).
- **NEVER** regenerate `bun.lock` inside a release PR, and never add a guard asserting lockfile workspace `version` fields match package.json — such a check is red after every release by construction (Releases below).
- **NEVER** use git worktrees — work directly in this checkout.
- **MUST** ship a paired `*.test.ts` with every module (two exemptions under Testing); no test, no merge.
- **MUST** pass `bin/check` and run the suite under both `bun test` and `node --test` locally before every commit.
- **MUST** keep provider wiring split exactly three ways — `credentials/` + `openrouter/` + `config/provider-presets.ts`; no fourth place constructs an `OpenRouterClient`.
- **NEVER** add, stub, or leave TODOs for out-of-scope v1 features (mailbox, MCP server, webhooks, Docker) — stop and surface instead (Out of scope below).

## Stack
| Concern | Value |
| --- | --- |
| Dev runtime | Bun — `bun run`, `bun test`, `bun.lock` |
| Portability | Code runs unchanged on Bun, Node ≥ 22, Deno ≥ 2.0; Bun-only APIs are a portability bug |
| Runtime APIs | `node:fs/promises`, `node:child_process`/`execa`, web `fetch` |
| Modules | ESM only, `"type": "module"`; named exports only |
| TypeScript | `^7.0.2`, `strict: true` |
| AI SDK | `ai` `^7.0.170`, `ToolLoopAgent` (v7; the AI SDK 5 name `experimental_Agent` survives only as an alias export of it, `ToolLoopAgent as Experimental_Agent`); MCP client `@ai-sdk/mcp` `^2.0.97` |
| Lint/format | Biome 2.6.6 — `bun run lint` = `biome check .` |
| Packages | `@developerz.ai/aitm` + `@developerz.ai/ai-claude-compat`, always the same version; aitm pins compat EXACTLY, versions move in lockstep (`bin/release-preflight` refuses a release otherwise) |

## Finding code: ulsp

Ask the `ulsp` MCP server before a grep and read loop: `explore` for where something is and how it works, `relations` for who calls it. Before you change a symbol run `impact`, and fix the cause its callers share. Grep stays right for strings, comments and config.

## Commands

Bun is pinned in `.bun-version`; `ci.yml` and `release.yml` read it, so a local `bin/check` and CI run the same Bun.
| `bin/` command | Runs |
| --- | --- |
| `bin/check` | The gate: `bun run typecheck && bun run typecheck:tests && bun run lint && bunx madge@8.0.0 --circular packages/*/src && npm run build -w @developerz.ai/ai-claude-compat && bun run test:node && npm run test:integration -w @developerz.ai/aitm` (the madge step is the import-cycle check; the compat build produces the compat package's only export, `dist/index.js`, which a clean checkout lacks) |
| `bin/setup` | `bun install && npm run build -w @developerz.ai/ai-claude-compat` |
| `bin/dev` | `bun packages/aitm/scripts/debug-start.ts` — dogfood aitm on a throwaway repo |
| `bin/stop` | No-op (nothing detected to stop) |
| `bin/release-preflight [<tag>]` | Run by `release.yml` before it builds: refuses packages out of lockstep, a pin that is not the version, a tag that is not `v<version>`, a commit not on `main`, or a version already on npm (see `PUBLISHING.md`) |

| Workspace script (root delegates per-package) | Runs |
| --- | --- |
| `build` | per-package tsc — aitm `tsc -b tsconfig.build.json`, compat `tsc -p tsconfig.json` (root delegates via `bun run --filter '*'`) |
| `typecheck` / `typecheck:tests` | Separate tsc projects: `typecheck` = src product code; `typecheck:tests` = src test files + the `test/` integration suite — both must pass |
| `test` | `AITM_INSTANT_SLEEP=1 bun test` — local only, never in CI |
| `test:node` | `node --test --import tsx "src/**/*.test.ts"` — the authoritative unit runner |
| `test:integration` | `node --test --import tsx "test/**/*.test.ts"` — real temp git repo + real `gh` sandbox |
| `lint` / `lint:fix` / `format` | `biome check .` / `biome check --write .` / `biome format --write .` |

| ci.yml job | Steps | Why |
| --- | --- | --- |
| `bun` | install, lint, madge circular, typecheck, typecheck:tests | no `bun test` — oven-sh/bun#5090; `typecheck:tests` also covers `packages/aitm/test/`, so integration-file type drift fails CI |
| `node` | `bun install --frozen-lockfile`, `build (compat runtime)` (`npm run build -w @developerz.ai/ai-claude-compat`), lint, `typecheck --workspaces`, `test:node --workspaces` | per-workspace npm scripts; only the install uses bun, from the tracked lockfile |
| `integration` | `bun install --frozen-lockfile`, `build (compat runtime)` (`npm run build -w @developerz.ai/ai-claude-compat`), `test:integration -w @developerz.ai/aitm` | 20-min budget; `e2e-smoke` self-skips without secrets |

`release.yml` publishes via npm OIDC trusted publishing (no NPM_TOKEN), npm pinned 11.5.2 (11.6.x regressed provenance), builds then publishes **ai-claude-compat first**, then aitm.

## Structure
- `bin/` — the commands above. `.github/workflows/` — `ci.yml` (3 jobs above) + `release.yml`.
- `packages/aitm/` — the CLI product (goal in → Planner/Worker/Reviewer loop → merged PRs): `src/` (module map below), `test/integration/` real-git e2e, `docs/` (incl. lint-excluded vendored AI SDK reference under `docs/vendor/`), `scripts/` (debug harness, smoke-e2e, benchmark).
- `packages/ai-claude-compat/` — Claude-Code-style agent primitives for the AI SDK; flat `src/`, one module per file with a paired test; depends only on `ai`/`zod`/`execa`; aitm depends on it, never the reverse.
- `.claude/skills/` — 4: `integration-suite`, `lockfile-resync`, `release-cut`, `verify-change` — open the matching `SKILL.md` from the checkout before doing that work. `.claude/agents/` — 4 agent definitions (`aitm-cli`, `provider-presets`, `run-state`, `task-loop`).

## Module map

`packages/aitm/src/` is one directory per responsibility; what each of the 24 owns is in [`docs/module-map.md`](docs/module-map.md). Read it before you add a module or are unsure where code goes.

## House style
- SOLID — one responsibility per module; a file with a second reason to change gets split.
- Every module ships with tests; SRP + tested is the bar.
- No premature abstraction — inline first, extract on the second real caller.
- **No legacy:** a replaced design is DELETED — not kept behind a flag, an optional field, a fallback branch, or a rename alias. A superseded path that still runs is untested in anger, drags its assumptions into new code, and fires exactly when something else already went wrong.
- A failure's safety net is "do less" (skip the phase, let the caller proceed as it would have), never "run the thing we just rejected".
- The only two exceptions, both about DATA rather than code: an on-disk state/config file written by an older version must still parse (`state/` migrations); a documented CLI/config key is renamed in one release with the old name removed, not aliased forever.
- No comments unless the WHY is non-obvious; names carry intent.
- **Biome formats code, not prose.** Its Markdown and YAML formatters are off in `biome.json` (`markdown.formatter.enabled` / `yaml.formatter.enabled` = `false`); the docs are hand-written (house-style tables, historical plan files) and the YAML is hand-tuned. Turn them on only in a PR that reformats every document it touches.
- Conventional commits; no co-author trailers.

## TypeScript
- `strict: true`; no `any`, no `as unknown as` — use `unknown` and narrow.
- `type` for data shapes; `interface` only when declaration merging is actually needed.
- Named exports only; no default exports.
- File names kebab-case, type names PascalCase, function names camelCase.

## Provider & AI SDK
- `CLAUDE.md` in a target repo is a *coding-style signal*, not a provider signal — feed it to subagent system prompts.
- Subagents-as-tools pattern (https://ai-sdk.dev/docs/agents/subagents): `Orchestrator` is the top-level agent; `Planner`, `Worker`, `Reviewer` are exposed to it as tools.
- The fixed three-way split: `credentials/` builds the injected model handle from `OPENROUTER_API_KEY` + resolved `baseURL`; `openrouter/` owns the catalog client, model-limits lookup, and server-tools; `config/provider-presets.ts` owns the named presets (`openrouter`/`zai`/`moonshot`/…) resolved into that baseURL/key pair — don't add a fourth place that constructs an `OpenRouterClient`.
- `@ai-sdk/provider` resolves to a single major across the tree: `ai` v7 and `@ai-sdk/mcp` v2 both need **v4** (4.0.37), and `@openrouter/ai-sdk-provider` v3 declares no provider dependency at all (peer dependencies only). npm hoists that one copy into `node_modules/@ai-sdk/provider`, and the root devDependency pins the same v4 line (`^4.0.37`), so the OpenRouter model's types match `ai`'s `LanguageModel` (`credentials/credentials.ts`). Don't move the hoisted copy off v4.

## Testing
- Every module has a paired `*.test.ts`. Two narrow exemptions, applied consistently: pure re-export barrels with no logic of their own (`export { ... } from './x.ts'` / `export type { ... }`) — e.g. `observability/step-progress.ts`; and test-only support/fixture modules consumed exclusively by `*.test.ts` files — e.g. `loop/work-loop-test-support.ts`. Everything else — including small constant/helper files with real logic — ships a paired test.
- Integration tests run against a real temp git repo and real `gh` against a sandbox account — the source of truth for behavior. Unit tests cover pure modules (`AgentConfigDetector`, `Credentials` resolution, plan parsing, PR-group sizing).
- No mocking of `gh` or the AI SDK in integration tests; mock only at module boundaries in unit tests.
- Tests must pass under both `bun test` and `node --test` (or `vitest run` with a Node target) locally before every commit. CI's `bun` job deliberately omits `bun test` (oven-sh/bun#5090), so the `node` + `integration` jobs are authoritative for portability enforcement.

## Releases, `--admin` and tolerated checks

Read [`docs/release-and-merge.md`](docs/release-and-merge.md) before a release, a lockfile resync, or a change to `--admin`, merge flow or `github/check-tolerance.ts`. A release bump never regenerates `bun.lock`; `--admin` never skips CI or ignores failing checks.

## Out of scope for v1
Do not add, do not stub, do not leave TODOs for:

- Mailbox / inbox features.
- Exposing `aitm` itself as an MCP server — never (Non-negotiables above).
- Webhooks or any inbound HTTP — **exception:** loopback-only OAuth redirects per RFC 8252 (`http://127.0.0.1:PORT` / `http://[::1]:PORT`) for native-app OAuth flows during MCP server authentication; remote inbound servers remain banned.
- Docker, devcontainers, or any containerization.

If a change pulls in any of these, stop and surface it instead of implementing.

## Note
Do not use git worktrees — work directly in this checkout. If a task is big enough to need subagents, run them as a team in this same checkout: split the work into disjoint pieces so no two agents touch the same files.
