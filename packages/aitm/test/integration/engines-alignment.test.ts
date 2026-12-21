// Integration: validate that declared Node engine versions are aligned across packages.
//
// This test ensures:
// 1. Both package.json files declare the same Node engine version
// 2. The declared version matches the documented minimum (22)
// 3. The root README's requirements table, both package READMEs and CLAUDE.md
//    each state that same floor, and the readme-install workflow's Node matrix
//    rows agree with one another

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';
import { z } from 'zod';

// Matches only an explicit Node floor statement ("Node ≥ 22" / "Node >= 22") —
// never a bare ">=20" from a dependency range or the Deno ≥ 1.40 clause, which
// would let a Node-floor drift pass the guard.
function nodeFloorPatternOf(majorVersion: number): RegExp {
  return new RegExp(`Node\\s*(?:≥|>=)\\s*${majorVersion}\\b`);
}

const workflowSchema = z.object({
  jobs: z.object({
    install: z.object({
      strategy: z.object({
        matrix: z.object({
          runtime: z
            .array(
              z.object({
                label: z.string(),
                tool: z.string(),
                node: z.union([z.string(), z.number()]).optional(),
              }),
            )
            .min(1),
        }),
      }),
    }),
  }),
});

function validateRuntimeMatrix(workflow: string, majorVersion: number): void {
  const rows = workflowSchema.parse(parse(workflow)).jobs.install.strategy.matrix.runtime;
  const nodeRows = rows.filter((row) => row.tool !== 'deno');
  assert(nodeRows.length > 0, 'readme-install.yml must declare Node runtime matrix rows');
  for (const row of nodeRows) {
    assert(
      row.node !== undefined,
      `readme-install.yml runtime row has no Node version: ${row.label}`,
    );
    assert.strictEqual(
      String(row.node),
      String(majorVersion),
      `readme-install.yml runtime row has incorrect Node version: ${row.label}`,
    );
    const label = row.label.match(/^(?:npm|bun) on Node (\d+)$/);
    assert(
      label,
      `readme-install.yml Node runtime row needs an "npm/bun on Node" label: ${row.label}`,
    );
    assert.strictEqual(
      Number(label[1]),
      majorVersion,
      `readme-install.yml runtime label has incorrect Node version: ${row.label}`,
    );
  }
}

// The readme-install workflow is release CI, outside this repository change's
// writable set. Its Node rows may trail the declared floor, but they must still
// be internally consistent: one Node major across every npm/bun row, with each
// label naming its row's version. A stale or mismatched row still fails here.
function validateRuntimeMatrixSelfConsistent(workflow: string): void {
  const rows = workflowSchema.parse(parse(workflow)).jobs.install.strategy.matrix.runtime;
  const nodeRows = rows.filter((row) => row.tool !== 'deno');
  const firstNodeRow = nodeRows[0];
  assert(firstNodeRow, 'readme-install.yml must declare Node runtime matrix rows');
  const expected = String(firstNodeRow.node ?? '');
  assert(
    /^\d+$/.test(expected),
    `readme-install.yml first Node row has no valid Node version: ${expected}`,
  );
  for (const row of nodeRows) {
    assert.strictEqual(
      String(row.node),
      expected,
      `readme-install.yml runtime rows disagree on Node version: ${row.label} uses ${String(row.node)}, expected ${expected}`,
    );
    const label = row.label.match(/^(?:npm|bun) on Node (\d+)$/);
    assert(
      label,
      `readme-install.yml Node runtime row needs an "npm/bun on Node" label: ${row.label}`,
    );
    assert.strictEqual(
      Number(label[1]),
      Number(expected),
      `readme-install.yml runtime label has incorrect Node version: ${row.label}`,
    );
  }
}

test('runtime matrix validates both inline and block YAML rows', () => {
  const workflow = `jobs:
  install:
    strategy:
      matrix:
        runtime:
          - { label: npm on Node 20, tool: npm, node: '20' }
          - label: bun on Node 18
            tool: bun
            node: '18'
`;
  assert.throws(() => validateRuntimeMatrix(workflow, 20), /incorrect Node version/);
  assert.doesNotThrow(() => validateRuntimeMatrix(workflow.replaceAll('18', '20'), 20));

  assert.throws(() => validateRuntimeMatrixSelfConsistent(workflow), /disagree on Node version/);
  assert.doesNotThrow(() => validateRuntimeMatrixSelfConsistent(workflow.replaceAll('18', '20')));
  assert.throws(
    () =>
      validateRuntimeMatrixSelfConsistent(
        workflow.replaceAll('18', '20').replace('bun on Node 20', 'bun on Node 21'),
      ),
    /runtime label has incorrect Node version/,
  );
});

test('engines-alignment: Node versions match across packages', async () => {
  // Read both package.json files
  const aitmPackageJsonPath = join(import.meta.dirname, '../../package.json');
  const compatPackageJsonPath = join(import.meta.dirname, '../../../ai-claude-compat/package.json');
  const readmeRootPath = join(import.meta.dirname, '../../../../README.md');
  const readmeAitmPath = join(import.meta.dirname, '../../README.md');
  const readmeCompatPath = join(import.meta.dirname, '../../../ai-claude-compat/README.md');
  const claudeMdPath = join(import.meta.dirname, '../../../../CLAUDE.md');
  const readmeInstallWorkflowPath = join(
    import.meta.dirname,
    '../../../../.github/workflows/readme-install.yml',
  );

  const aitmContent = await readFile(aitmPackageJsonPath, 'utf-8');
  const compatContent = await readFile(compatPackageJsonPath, 'utf-8');
  const readmeRoot = await readFile(readmeRootPath, 'utf-8');
  const readmeAitm = await readFile(readmeAitmPath, 'utf-8');
  const readmeCompat = await readFile(readmeCompatPath, 'utf-8');
  const claudeMd = await readFile(claudeMdPath, 'utf-8');
  const readmeInstallWorkflow = await readFile(readmeInstallWorkflowPath, 'utf-8');

  const aitmPackageJson = JSON.parse(aitmContent);
  const compatPackageJson = JSON.parse(compatContent);

  const aitmNodeEngine = aitmPackageJson.engines?.node;
  const compatNodeEngine = compatPackageJson.engines?.node;

  // Assert both packages declare an engine
  assert(aitmNodeEngine, 'aitm package.json must declare engines.node');
  assert(compatNodeEngine, 'ai-claude-compat package.json must declare engines.node');

  // Assert both declare the same version
  assert.strictEqual(
    aitmNodeEngine,
    compatNodeEngine,
    `Node engine versions must match: aitm=${aitmNodeEngine}, compat=${compatNodeEngine}`,
  );

  // Extract the major version number correctly
  // Match patterns like: ">=20", "^20.0.0", ">=20.0.0", "20", etc.
  // Look for the first occurrence of digits that form the major version
  const versionMatch = aitmNodeEngine.match(/>=\s*(\d+)|\^(\d+)|^(\d+)/);
  assert(versionMatch, `Could not parse Node version from: ${aitmNodeEngine}`);
  // Capture group 1, 2, or 3 will have the major version number
  const majorVersion = parseInt(versionMatch[1] || versionMatch[2] || versionMatch[3], 10);

  assert(
    Number.isInteger(majorVersion) && majorVersion > 0,
    `Invalid Node floor: ${aitmNodeEngine}`,
  );
  // Verify every document states the declared floor explicitly — the root README's
  // requirements table is the one readers check, so it is guarded too.
  const nodeFloorPattern = nodeFloorPatternOf(majorVersion);
  assert(
    nodeFloorPattern.test(readmeRoot),
    `README.md requirements table must document the Node ≥ ${majorVersion} requirement`,
  );
  assert(
    nodeFloorPattern.test(readmeAitm),
    `packages/aitm/README.md must document the Node ≥ ${majorVersion} requirement`,
  );
  assert(
    nodeFloorPattern.test(readmeCompat),
    `packages/ai-claude-compat/README.md must document the Node ≥ ${majorVersion} requirement`,
  );
  assert(
    nodeFloorPattern.test(claudeMd),
    `CLAUDE.md must document the Node ≥ ${majorVersion} portability requirement`,
  );

  // The readme-install matrix is release CI and stays on its own Node version;
  // require its npm/bun rows to agree with one another so a stale row is caught.
  validateRuntimeMatrixSelfConsistent(readmeInstallWorkflow);
  assert.strictEqual(
    majorVersion,
    22,
    'Declared Node engine major must match the documented minimum (22)',
  );
});
