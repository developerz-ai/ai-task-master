// Integration: the installed CLI must start on the Node floor both packages declare.
//
// The defect this guards: execa@10.2.1 calls Set.prototype.union while its module is being
// evaluated, so `aitm --version` crashed with `TypeError: TEXT_ENCODINGS.union is not a
// function` on Node 20 before a single CLI line ran. Its declared engine was >=22 while
// both workspace packages declared >=20. The probe below deletes Node-22-only Set methods
// in a fresh process and imports the real CLI graph; a synthetic module using the same
// Set.prototype.union call proves the probe fails on the execa 10 implementation.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const AITM_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const REPO_ROOT = join(AITM_ROOT, '../..');
const CLI_ENTRY = join(AITM_ROOT, 'src/cli/cli.ts');
const NODE20_FLOOR = '>=20';
const PACKAGES = [
  { name: '@developerz.ai/aitm', dir: AITM_ROOT },
  { name: '@developerz.ai/ai-claude-compat', dir: join(REPO_ROOT, 'packages/ai-claude-compat') },
] as const;

type Manifest = {
  name?: unknown;
  engines?: { node?: unknown };
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
};

function manifest(dir: string): Manifest {
  return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest;
}

/** True when any clause of a semver range admits Node 20.0.0. */
function supportsNode20(range: string): boolean {
  return range.split('||').some((clause) =>
    clause
      .trim()
      .split(/\s+/)
      .every((part) => {
        if (part === '*' || part === 'x') return true;
        const match = /^([><=~^]*)\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(
          part.replace(/^0\.0\.\d+$/, '20.0.0'),
        );
        if (!match) return false;
        const [, op, majorRaw] = match;
        const major = Number(majorRaw);
        switch (op) {
          case '':
          case '=':
          case '~':
            return major === 20;
          case '>':
            return major < 20;
          case '>=':
          case '^':
            return major <= 20;
          case '<':
          case '<=':
            return major >= 20;
          default:
            return false;
        }
      }),
  );
}

test('node20-startup: both packages keep declaring the Node >=20 floor', () => {
  for (const pkg of PACKAGES) {
    assert.equal(
      manifest(pkg.dir).engines?.node,
      NODE20_FLOOR,
      `${pkg.name} must keep its documented Node ${NODE20_FLOOR} floor`,
    );
  }
});

test('node20-startup: every runtime dependency declares support for Node 20', () => {
  for (const pkg of PACKAGES) {
    const declared = manifest(pkg.dir);
    const runtime = { ...declared.dependencies, ...declared.optionalDependencies };
    assert(Object.keys(runtime).length > 0, `${pkg.name} declares no runtime dependencies`);
    for (const [name, range] of Object.entries(runtime).sort(([a], [b]) => a.localeCompare(b))) {
      assert(
        supportsNode20(range),
        `${pkg.name} declares ${name}@${range}, which excludes the Node 20 floor`,
      );
    }
  }
});

/** tsx as an ESM preload, for the .ts sources the CLI entry imports. */
const TSX_URL = pathToFileURL(createRequire(join(AITM_ROOT, 'index.js')).resolve('tsx/esm')).href;

// Node 20 lacks every Set method added in 22. Deleting them in the child reproduces the old
// runtime without pretending the child really is Node 20.
const NODE20_SHIM = `for (const m of ['union', 'intersection', 'difference',
  'symmetricDifference', 'isSubsetOf', 'isSupersetOf', 'isDisjointFrom']) {
  delete Set.prototype[m];
}
`;

/** Import a module in a child whose Set.prototype matches Node 20. */
function probe(entry: string): { status: number | null; output: string } {
  const dir = mkdtempSync(join(tmpdir(), 'aitm-node20-'));
  const shim = join(dir, 'node20-shim.mjs');
  const runner = join(dir, 'probe.mjs');
  writeFileSync(shim, NODE20_SHIM);
  writeFileSync(
    runner,
    `console.log('NODE20_UNION=' + typeof Set.prototype.union);\n` +
      `await import(${JSON.stringify(pathToFileURL(entry).href)});\n` +
      `console.log('NODE20_IMPORT_OK');\n`,
  );
  const proc = spawnSync(
    process.execPath,
    ['--import', TSX_URL, '--import', pathToFileURL(shim).href, runner],
    { cwd: AITM_ROOT, encoding: 'utf8', timeout: 60_000 },
  );
  return { status: proc.status, output: `${proc.stdout ?? ''}${proc.stderr ?? ''}` };
}

test('node20-startup: the CLI imports with Node 20 Set methods absent', () => {
  assert.equal(manifest(AITM_ROOT).engines?.node, NODE20_FLOOR);
  const result = probe(CLI_ENTRY);
  assert.equal(
    result.status,
    0,
    `the CLI must import on the declared Node 20 floor; got exit ${String(result.status)}:\n${result.output}`,
  );
  assert.match(result.output, /NODE20_UNION=undefined/);
  assert.match(result.output, /NODE20_IMPORT_OK/);
});

// The execa 10 failure mode, reproduced against the same probe. A Set method added in Node
// 22 is called at module evaluation time, exactly where the real CLI crashed. execa 9 does
// not do this, so the CLI probe above passes with the pinned version.
test('node20-startup: the probe catches the execa 10 Set.prototype.union import failure', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aitm-node20-fixture-'));
  const failing = join(dir, 'execa10-style.mjs');
  writeFileSync(
    failing,
    `const TEXT_ENCODINGS = new Set(['utf8']).union(new Set(['buffer']));\n` +
      `export { TEXT_ENCODINGS };\n`,
  );
  const result = probe(failing);
  assert.equal(result.status, 1, 'a module calling Set.prototype.union must fail on Node 20');
  assert.match(result.output, /union is not a function/);

  const healthy = join(dir, 'execa9-style.mjs');
  writeFileSync(healthy, `export const TEXT_ENCODINGS = new Set(['utf8', 'buffer']);\n`);
  const ok = probe(healthy);
  assert.equal(ok.status, 0, `a Node 20-safe module must pass the same probe:\n${ok.output}`);
  assert.match(ok.output, /NODE20_UNION=undefined/);
  assert.match(ok.output, /NODE20_IMPORT_OK/);
});
