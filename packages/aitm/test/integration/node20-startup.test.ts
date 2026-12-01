// Regression: execa@10.2.1 (engines node>=22) throws
// `TEXT_ENCODINGS.union is not a function` under Node 20 because cli.ts ->
// commands.ts -> github-client.ts imports execa at startup, so `aitm --version`
// dies before printing anything. The repair pins execa back to ^9.6.1.
//
// Runs only on Node 20 — the broken revision's failure surface — and skips on
// every other runtime. Spawns the built CLI (`packages/aitm/dist/cli/cli.js`)
// so the test fails on the broken package (non-zero exit) and passes on the
// repaired one (exit 0 + the version line).
//
// Runs under `node --test --import tsx` (the authoritative runner) and `bun test`.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const BUILT_CLI = join(REPO_ROOT, 'packages', 'aitm', 'dist', 'cli', 'cli.js');
const PACKAGE_JSON = join(REPO_ROOT, 'packages', 'aitm', 'package.json');

const NODE_MAJOR = Number(process.versions.node.split('.')[0]);

function readAitmVersion(): string {
  const parsed: unknown = JSON.parse(readFileSync(PACKAGE_JSON, 'utf8'));
  if (
    typeof parsed === 'object' &&
    parsed !== null &&
    'version' in parsed &&
    typeof (parsed as { version: unknown }).version === 'string'
  ) {
    return (parsed as { version: string }).version;
  }
  throw new Error(`no version field in ${PACKAGE_JSON}`);
}

function runBuiltAitm(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const proc = spawnSync(process.execPath, [BUILT_CLI, ...args], { encoding: 'utf8' });
  return {
    status: proc.status,
    stdout: proc.stdout?.toString() ?? '',
    stderr: proc.stderr?.toString() ?? '',
  };
}

describe('node20-startup: aitm --version on Node 20', () => {
  it('exits 0 and prints the version (fails on execa@10.2.1, passes on ^9.6.1)', {
    skip:
      NODE_MAJOR !== 20
        ? `runs only on Node 20 (the execa@10.2.1 engines>=22 failure surface); detected Node ${process.versions.node}`
        : false,
  }, () => {
    const version = readAitmVersion();
    const run = runBuiltAitm(['--version']);
    assert.equal(
      run.status,
      0,
      `aitm --version exited ${run.status ?? 'unknown'} (stderr: ${run.stderr})`,
    );
    assert.strictEqual(run.stdout.trim(), version);
  });
});
