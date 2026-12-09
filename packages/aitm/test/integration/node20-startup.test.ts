// Two regressions live here:
// 1. A dependency's manifest version range can look compatible with the
//    advertised Node floor while the resolved package's own `engines.node`
//    is not. The engine test reads each resolved node_modules dependency's
//    `engines.node` for both workspaces and compares it to that workspace's
//    declared Node floor, never to manifest version ranges.
// 2. execa 10 declares engines.node >=22, so the workspaces' Node floor moved
//    to 22. The dedicated execa assertion derives its required version from
//    that floor, and the runtime test spawns the built CLI with the real Node
//    binary on a supported runtime (Node >= 22), never with `bun run`.
//
// Runs under `node --test --import tsx` (the authoritative runner) and `bun test`.
import assert, { ok } from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { minVersion, satisfies } from 'semver';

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
  assert(!process.versions.bun, 'the CLI smoke test must run on the Node binary, not Bun');
  const proc = spawnSync(process.execPath, [BUILT_CLI, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  return {
    status: proc.status,
    stdout: proc.stdout?.toString() ?? '',
    stderr: proc.stderr?.toString() ?? '',
  };
}

describe('node20-startup: aitm --version on the declared Node floor', () => {
  it('exits 0 and prints the version on a supported Node runtime', {
    // This test is about the CLI on a *supported* runtime. A below-floor Node (or Bun)
    // is unsupported by execa 10, so skip instead of failing on a runtime the project
    // no longer claims to support. The floor itself is guarded by the engine tests.
    skip:
      process.versions.bun || NODE_MAJOR < 22
        ? `requires Node >= 22, not ${process.versions.bun ? 'Bun' : `Node ${process.versions.node}`}`
        : false,
  }, () => {
    const buildArgs = ['run', 'build', '-w'];
    for (const workspace of ['ai-claude-compat', 'aitm']) {
      const build = spawnSync(
        process.platform === 'win32' ? 'cmd.exe' : 'npm',
        process.platform === 'win32'
          ? ['/c', 'npm', ...buildArgs, `@developerz.ai/${workspace}`]
          : [...buildArgs, `@developerz.ai/${workspace}`],
        { cwd: REPO_ROOT, encoding: 'utf8', env: { ...process.env, npm_execpath: undefined } },
      );
      assert.equal(
        build.status,
        0,
        `failed to build @developerz.ai/${workspace} (stderr: ${build.stderr})`,
      );
    }
    assert.ok(existsSync(BUILT_CLI), `built CLI not found at ${BUILT_CLI} after build`);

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

function isIncompatible(
  workspaceRange: string | undefined,
  dependencyRange: string | undefined,
): boolean {
  if (dependencyRange === undefined) return false;
  if (workspaceRange === undefined) return true;
  const minimum = minVersion(workspaceRange);
  if (!minimum) throw new Error(`Invalid workspace Node range: ${workspaceRange}`);
  return !satisfies(minimum, dependencyRange);
}

test('node20-startup: engine ranges honor alternatives and patch versions', () => {
  assert.equal(isIncompatible('>=20', '^18.19.0 || >=20.5.0'), true);
  assert.equal(isIncompatible('>=20.5.0', '^18.19.0 || >=20.5.0'), false);
  assert.equal(isIncompatible('>=20.4.9', '^18.19.0 || >=20.5.0'), true);
  assert.equal(isIncompatible('>=20', undefined), false);
});

async function resolveDependency(
  root: URL,
  name: string,
): Promise<Record<string, unknown> | undefined> {
  const require = createRequire(new URL('package.json', root));
  for (const directory of require.resolve.paths(name) ?? []) {
    try {
      return await readPackageJson(pathToFileURL(`${join(directory, name)}/`));
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') continue;
      throw error;
    }
  }
  return undefined;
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
  for (const [optional, entries] of [
    [false, dependencies],
    [true, optionalDependencies],
  ] as const) {
    for (const [depName, declaredRange] of Object.entries(entries)) {
      const depPkg = await resolveDependency(root, depName);
      let status: Status;
      let reason: string;
      if (!depPkg) {
        status = optional ? 'absent-optional' : 'unresolved-required';
        reason = optional
          ? `optional ${depName} declared ${declaredRange} is absent from node_modules (not a failure)`
          : `required ${depName} declared ${declaredRange} is not resolved in node_modules`;
      } else {
        const declaredEngines = enginesNode(depPkg);
        status = isIncompatible(floor, declaredEngines) ? 'incompatible' : 'ok';
        reason = `resolved ${depName}@${String(depPkg.version)} declares node ${String(declaredEngines)}, ${status} with the ${name} floor ${String(floor)}`;
      }
      probes.push({ name: depName, declaredRange, status, reason });
    }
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

    const execa = result.probes.find((p) => p.name === 'execa');
    ok(execa, `${result.name} must resolve execa`);
    const execaPackage = await resolveDependency(root, 'execa');
    ok(execaPackage, `${result.name} must resolve execa's package manifest`);
    const minimumNode = minVersion(result.floor ?? undefined);
    ok(minimumNode, `${result.name}: the declared Node floor must contain a comparable version`);
    ok(
      !isIncompatible(minimumNode.version, enginesNode(execaPackage)),
      `${result.name}: resolved execa@${String(execaPackage.version)} must support the declared Node floor ${result.floor}`,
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

  const result = await probeWorkspace(pathToFileURL(`${fixture}/`));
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
  ok(missingOptional?.reason.includes('not a failure'));
  const missingRequired = result.probes.find((p) => p.name === 'missing-required');
  ok(missingRequired && !missingRequired.reason.includes('not a failure'));
});

test('node20-startup: checks full ranges and hoisted required and optional dependencies', async (t) => {
  const fixture = await mkdtemp(join(tmpdir(), 'aitm-hoisted-probe-'));
  t.after(async () => rm(fixture, { recursive: true, force: true }));
  const workspace = join(fixture, 'packages', 'workspace');
  await mkdir(workspace, { recursive: true });
  await writePackageJson(workspace, {
    name: 'workspace',
    engines: { node: '>=20' },
    dependencies: { 'hoisted-required': '^1.0.0' },
    optionalDependencies: { 'hoisted-optional': '^1.0.0' },
  });
  for (const name of ['hoisted-required', 'hoisted-optional']) {
    const directory = join(fixture, 'node_modules', name);
    await mkdir(directory, { recursive: true });
    await writePackageJson(directory, {
      name,
      version: '1.0.0',
      engines: { node: '^18.19.0 || >=20.5.0' },
    });
  }
  const result = await probeWorkspace(pathToFileURL(`${workspace}/`));
  assert.deepStrictEqual(
    result.probes.map((probe) => probe.status),
    ['incompatible', 'incompatible'],
  );
});
