// Two regressions live here:
// 1. execa@10.2.1 (engines node>=22) throws `TEXT_ENCODINGS.union is not a
//    function` under Node 20 because cli.ts -> commands.ts -> github-client.ts
//    imports execa at startup, so `aitm --version` dies before printing
//    anything. The repair pins execa back to ^9.6.1. The runtime test spawns
//    the built CLI and runs only on Node 20, the broken revision's surface.
// 2. PR #446: a dependency's manifest version range can look compatible with
//    the advertised Node floor while the resolved package's own `engines.node`
//    is not. The engine test reads each resolved node_modules dependency's
//    `engines.node` for both workspaces and compares it to that workspace's
//    Node floor, never to manifest version ranges.
//
// Runs under `node --test --import tsx` (the authoritative runner) and `bun test`.
import assert, { ok } from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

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

type Status = 'ok' | 'incompatible' | 'unresolved-required' | 'absent-optional';

interface DependencyProbe {
  name: string;
  declaredRange: string;
  status: Status;
  reason: string;
}

interface WorkspaceProbe {
  name: string;
  floor: string | undefined;
  probes: DependencyProbe[];
}

function enginesNode(pkg: Record<string, unknown>): string | undefined {
  const engines = pkg.engines;
  if (engines && typeof engines === 'object' && 'node' in engines) {
    const node = (engines as Record<string, unknown>).node;
    return typeof node === 'string' ? node : undefined;
  }
  return undefined;
}

function parseFloor(range: string | undefined): number | undefined {
  if (!range) return undefined;
  const match = range.match(/\d+/);
  return match ? Number(match[0]) : undefined;
}

// A resolved dependency is incompatible when its own engines.node floor is
// higher than the workspace's advertised floor. A dependency with no declared
// floor makes no promise either way; a workspace with no floor guarantees
// nothing, so any declared dependency floor is incompatible with it.
function isIncompatible(
  workspaceFloor: number | undefined,
  dependencyFloor: number | undefined,
): boolean {
  if (dependencyFloor === undefined) return false;
  if (workspaceFloor === undefined) return true;
  return dependencyFloor > workspaceFloor;
}

async function readPackageJson(location: URL): Promise<Record<string, unknown>> {
  const text = await readFile(new URL('package.json', location), 'utf8');
  return JSON.parse(text) as Record<string, unknown>;
}

// Both the workspace manifest and each dependency package.json are read from
// disk; the declared version range is carried into the probe for diagnostics
// only. Compatibility is decided solely by the resolved dependency's engines.
async function probeWorkspace(root: URL): Promise<WorkspaceProbe> {
  const pkg = await readPackageJson(root);
  const name = String(pkg.name ?? '');
  const floor = enginesNode(pkg);
  const dependencies = (pkg.dependencies ?? {}) as Record<string, string>;
  const optionalDependencies = (pkg.optionalDependencies ?? {}) as Record<string, string>;
  const probes: DependencyProbe[] = [];
  const rootFs = fileURLToPath(root);

  for (const [depName, declaredRange] of Object.entries(dependencies)) {
    const depRoot = pathToFileURL(join(rootFs, 'node_modules', depName) + '/');
    let status: Status;
    let reason: string;
    try {
      const depPkg = await readPackageJson(depRoot);
      const declaredEngines = enginesNode(depPkg);
      if (isIncompatible(parseFloor(floor), parseFloor(declaredEngines))) {
        status = 'incompatible';
        reason = `resolved ${depName}@${String(depPkg.version)} requires node ${String(declaredEngines)}, above the ${name} floor ${String(floor)}`;
      } else {
        status = 'ok';
        reason = `resolved ${depName}@${String(depPkg.version)} declares node ${String(declaredEngines)}, compatible with the ${name} floor`;
      }
    } catch (e) {
      status = 'unresolved-required';
      const message = e instanceof Error ? e.message : String(e);
      reason = `required ${depName} declared ${declaredRange} is not resolved in node_modules: ${message}`;
    }
    probes.push({ name: depName, declaredRange, status, reason });
  }

  for (const [depName, declaredRange] of Object.entries(optionalDependencies)) {
    const depRoot = pathToFileURL(join(rootFs, 'node_modules', depName) + '/');
    let status: Status;
    let reason: string;
    try {
      const depPkg = await readPackageJson(depRoot);
      const declaredEngines = enginesNode(depPkg);
      if (isIncompatible(parseFloor(floor), parseFloor(declaredEngines))) {
        status = 'incompatible';
        reason = `optional ${depName}@${String(depPkg.version)} requires node ${String(declaredEngines)}, above the ${name} floor`;
      } else {
        status = 'ok';
        reason = `optional ${depName}@${String(depPkg.version)} is compatible with the ${name} floor`;
      }
    } catch {
      // An absent optional dependency is allowed; the status keeps it distinct
      // from an unresolved required dependency, which fails the check below.
      status = 'absent-optional';
      reason = `optional ${depName} declared ${declaredRange} is absent from node_modules (not a failure)`;
    }
    probes.push({ name: depName, declaredRange, status, reason });
  }

  return { name, floor, probes };
}

async function writePackageJson(
  directory: string,
  contents: Record<string, unknown>,
): Promise<void> {
  await writeFile(join(directory, 'package.json'), JSON.stringify(contents), 'utf8');
}

test('node20-startup: resolved dependency engines are checked against the advertised Node floor', async () => {
  const workspaces = [
    new URL('../../', import.meta.url),
    new URL('../../../ai-claude-compat/', import.meta.url),
  ];

  for (const root of workspaces) {
    const result = await probeWorkspace(root);
    ok(result.floor, `${result.name} must declare engines.node`);
    ok(result.probes.length > 0, `${result.name} must have resolved dependencies to check`);

    // Every required dependency must have been read from its resolved
    // node_modules package.json: no required dep may be missing, and each
    // must carry a status decided from engines.node, never the manifest range.
    const unresolvedRequired = result.probes.filter((p) => p.status === 'unresolved-required');
    assert.deepStrictEqual(
      unresolvedRequired.map((p) => p.name),
      [],
      `${result.name}: every required dependency must resolve in node_modules`,
    );
    for (const probe of result.probes) {
      ok(
        ['ok', 'incompatible', 'absent-optional'].includes(probe.status),
        `${result.name}: ${probe.name} has unexpected status ${probe.status}`,
      );
      ok(probe.reason.length > 0, `${result.name}: ${probe.name} must record why`);
    }

    // execa 9.6.1 resolves with engines.node '^18.19.0 || >=20.5.0', so its
    // manifest range notwithstanding, the resolved-floor check calls it ok.
    // Asserting this guards against the stale PR #446 claim that execa is
    // Node-20 incompatible.
    const execa = result.probes.find((p) => p.name === 'execa');
    ok(execa, `${result.name} must resolve execa`);
    assert.strictEqual(
      execa.status,
      'ok',
      `${result.name}: resolved execa 9.x must be compatible with the Node 20 floor`,
    );

    for (const absent of result.probes.filter((p) => p.status === 'absent-optional')) {
      ok(
        absent.reason.includes('not a failure'),
        `absent optional ${absent.name} must not be counted as a failure`,
      );
    }
  }
});

// Controlled fixture for the branch no real dependency exercises in this
// checkout: a required dep whose manifest range looks fine but whose resolved
// engines.node is above the floor, an optional dep with the same engines above
// the floor, a missing required dep, and a missing optional dep. The four
// statuses must stay distinct, and only the required-incompatible one is a
// failure in probeWorkspace's output.
test('node20-startup: engine check flags incompatible required deps and distinguishes optional absence', async (t) => {
  const fixture = await mkdtemp(join(tmpdir(), 'aitm-engine-probe-'));
  t.after(async () => {
    await rm(fixture, { recursive: true, force: true });
  });

  await writePackageJson(fixture, {
    name: 'engine-probe-fixture',
    engines: { node: '>=20' },
    dependencies: {
      'looks-fine': '^1.0.0',
      'missing-required': '^2.0.0',
    },
    optionalDependencies: {
      'too-new-optional': '^3.0.0',
      'missing-optional': '^4.0.0',
    },
  });

  const resolvedDeps = join(fixture, 'node_modules');
  await mkdir(resolvedDeps);
  for (const [name, contents] of [
    ['looks-fine', { name: 'looks-fine', version: '1.4.0', engines: { node: '>=22' } }],
    ['too-new-optional', { name: 'too-new-optional', version: '3.0.0', engines: { node: '>=24' } }],
  ] as const) {
    const directory = join(resolvedDeps, name);
    await mkdir(directory);
    await writePackageJson(directory, contents);
  }

  const result = await probeWorkspace(pathToFileURL(fixture + '/'));
  assert.strictEqual(result.floor, '>=20');

  const statusByName = new Map(result.probes.map((p) => [p.name, p.status]));
  assert.strictEqual(
    statusByName.get('looks-fine'),
    'incompatible',
    'a required dep with a benign manifest range must be flagged from its resolved engines.node',
  );
  assert.strictEqual(
    statusByName.get('missing-required'),
    'unresolved-required',
    'a missing required dep is a distinct failure status',
  );
  assert.strictEqual(
    statusByName.get('missing-optional'),
    'absent-optional',
    'a missing optional dep is not an unresolved required dep',
  );
  assert.strictEqual(
    statusByName.get('too-new-optional'),
    'incompatible',
    'a resolved optional dep above the floor is checked against engines too',
  );

  const missingOptional = result.probes.find((p) => p.name === 'missing-optional');
  ok(missingOptional && missingOptional.reason.includes('not a failure'));
  const missingRequired = result.probes.find((p) => p.name === 'missing-required');
  ok(missingRequired && !missingRequired.reason.includes('not a failure'));
});
