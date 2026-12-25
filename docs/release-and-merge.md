# Branch protection, releases and tolerated checks

Moved out of the root `CLAUDE.md`, which says when to read it.

## Branch protection & `--admin`
- On a repo whose base branch requires an approving review, `gh pr merge` on a solo-authored PR is refused with "the base branch policy prohibits the merge" even with every check green, and an aitm run blocks on that finished PR. `--admin` (`aitm start … --admin`, `aitm merge-pr --pr N --admin`) merges past it and needs repo-admin rights.
- `--admin` overrides the policy — it does not satisfy it. It never skips CI or ignores failing checks (those still route to the CI-fix loop); it only advances a CI *timeout* to the review stage rather than blocking.

## Releases and `bun.lock`
- **A release bump never regenerates `bun.lock`.** Bump the three version lines (both package `version` fields + aitm's exact `@developerz.ai/ai-claude-compat` pin), run `bun install`, open the PR. The lockfile is not part of a release.
- `bun.lock`'s workspace `version` entries lag the published versions **on purpose**. Never "fix" that with a matching guard: `bun install` rewrites the lockfile only when *resolution* changes, and a `version` field moving is not one — an equality check is red after every release by construction, and the only way to green it is to regenerate, which is the thing the rule exists to prevent.
- **Regenerating is a dependency upgrade, not a metadata fix.** Deleting `bun.lock` and reinstalling resolves every unpinned range to current (measured on #327: 71 packages moved — `ai` 6.0.182 → 6.0.240, `@ai-sdk/provider` 3.0.10 → 3.0.14, `@biomejs/biome` 2.4.15 → 2.5.6, `@types/node`, `tsx`, the whole `@sentry/*`/`@esbuild/*` sets — while the workspace `version` lines were 3 of 160 changed lines). Landing that inside a release PR would ship an unreviewed SDK upgrade under a title about something else.
- So: resync the lockfile in **its own PR**, whose subject is the upgrade. Enumerate the moved packages in the body and verify `typecheck`, `typecheck:tests`, `lint`, and `node --test` against the upgraded tree — `bun install --frozen-lockfile` passing proves nothing here, since it does not gate on the workspace `version` field. Bump `biome.json`'s `$schema` in the same PR when biome moves (`bunx @biomejs/biome migrate --write`), and keep Biome's Markdown/YAML formatters off (House style).

## Tolerated check failures
- `github/check-tolerance.ts` holds a whitelist of `{ check, description, reason, match }` rules; a failure matching one is treated as *skipped*, so `waitForChecks` neither reports it as failed nor loops on it. Built in: **CodeRabbit quota failures** — `match: 'contains'` on `rate limit` and `limit reached`. A real verdict (`1 issue found`, `Review failed`) contains neither and still fails CI, as does the same message from any other check.
- Add an exception by appending a rule (`match: 'contains'` when a service words one condition several ways), or without a release via `AITM_TOLERATED_CHECK_FAILURES="check=description;other=description"` — env rules are always exact. Mirrors `claude-task-master`'s `github/check_tolerance.py`.
