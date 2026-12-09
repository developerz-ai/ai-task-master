// Integration: validate that declared Node engine versions are aligned across packages.
//
// This test ensures:
// 1. Both package.json files declare the same Node engine version
// 2. The declared version matches the documented minimum (22)
// 3. The root README's requirements table, both package READMEs, CLAUDE.md and
//    the readme-install workflow's Node matrix rows each state that same floor

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';
import { z } from 'zod';

// Matches only an explicit Node floor statement ("Node ≥ 20" / "Node >= 22") —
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
});

test('runtime matrix rejects a stale Node label even when the node value is current', () => {
  // A row can advertise the new Node version in `node:` (which setup-node uses)
  // while its human-facing label still says the old floor. Both must move: CI
  // uses the value, a reader uses the label, and each was observed drifting.
  const staleLabel = `jobs:
  install:
    strategy:
      matrix:
        runtime:
          - { label: npm on Node 20, tool: npm, node: '22' }
`;
  assert.throws(
    () => validateRuntimeMatrix(staleLabel, 22),
    /runtime label has incorrect Node version/,
  );

  const staleValue = staleLabel
    .replace('npm on Node 20', 'npm on Node 22')
    .replace("node: '22'", "node: '20'");
  assert.throws(() => validateRuntimeMatrix(staleValue, 22), /incorrect Node version/);

  const aligned = staleLabel.replace('npm on Node 20', 'npm on Node 22');
  assert.doesNotThrow(() => validateRuntimeMatrix(aligned, 22));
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

  // The README install check runs the published CLI on the runtime this matrix
  // selects. A stale Node row leaves those jobs red after the floor moves.
  validateRuntimeMatrix(readmeInstallWorkflow, majorVersion);
  assert.strictEqual(
    majorVersion,
    22,
    'Declared Node engine major must match the documented minimum (22)',
  );
});
