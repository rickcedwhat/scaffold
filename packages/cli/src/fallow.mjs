import fs from 'node:fs';
import path from 'node:path';

const managers = {
  npm: { locks: ['package-lock.json', 'npm-shrinkwrap.json'], install: 'npm ci' },
  pnpm: { locks: ['pnpm-lock.yaml'], install: 'pnpm install --frozen-lockfile' },
  yarn: { locks: ['yarn.lock'], install: 'yarn install --immutable' },
  bun: { locks: ['bun.lock', 'bun.lockb'], install: 'bun install --frozen-lockfile' },
};

export function workspaceManager(root) {
  const { packageManager } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const locked = Object.keys(managers).filter((key) =>
    managers[key].locks.some((file) => fs.existsSync(path.join(root, file))),
  );
  if (!packageManager && locked.length > 1)
    throw new Error('Set packageManager to disambiguate lockfiles.');
  const name = packageManager?.split('@')[0] ?? locked[0] ?? 'npm';
  if (!Object.hasOwn(managers, name)) throw new Error('Unsupported workspace package manager.');
  const classic =
    name === 'yarn' &&
    (packageManager?.startsWith('yarn@1.') ||
      (!packageManager && !fs.existsSync(path.join(root, '.yarnrc.yml'))));
  return {
    name,
    install: classic ? 'yarn install --frozen-lockfile' : managers[name].install,
    declared: Boolean(packageManager),
  };
}

function setup(manager) {
  if (manager.name === 'bun') return '      - uses: oven-sh/setup-bun@v2\n';
  if (manager.name === 'pnpm' && !manager.declared) {
    return '      - uses: pnpm/action-setup@v4\n        with:\n          version: 10\n';
  }
  return ['pnpm', 'yarn'].includes(manager.name) ? '      - run: corepack enable\n' : '';
}

export function addFallow(targetDir, manifest) {
  manifest.devDependencies ??= {};
  manifest.devDependencies.fallow = '4.2.0';
  Object.assign(manifest.scripts, {
    'fallow:audit': 'fallow audit',
    'fallow:brief': 'fallow audit --brief',
    'fallow:decisions': 'fallow audit --decisions',
  });

  const config = { audit: { gate: 'new-only' } };
  // Vite and TanStack entry points are auto-discovered. The starter exposes
  // validated env for app code but initially imports it only for validation.
  if (manifest.devDependencies.vite && fs.existsSync(path.join(targetDir, 'src/env.ts'))) {
    config.ignoreExports = [{ file: 'src/env.ts', exports: ['env'] }];
  }
  if (manifest.devDependencies['@tanstack/router-plugin']) {
    config.ignorePatterns = ['src/routeTree.gen.ts', '.tanstack/**'];
  }
  fs.writeFileSync(path.join(targetDir, '.fallowrc.json'), JSON.stringify(config, null, 2) + '\n', {
    flag: 'wx',
  });
  fs.appendFileSync(path.join(targetDir, '.gitignore'), '\n.fallow/\n');
}

export function writeAuditWorkflow({ repoRoot, targetDir, name, manager }) {
  // Standalone copies must never write into the source repository.
  if (path.resolve(targetDir) !== path.resolve(repoRoot, 'examples', name)) return;
  const dir = path.join(repoRoot, '.github/workflows');
  const filename = 'fallow-' + name + '.yml';
  const workflow = `name: Fallow (${name})
on:
  pull_request:
    paths:
      - 'examples/${name}/**'
      - '.github/workflows/${filename}'

permissions:
  contents: read

jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: actions/setup-node@v4
        with:
          node-version: 22
${setup(manager)}      - run: ${manager.install}
      - name: Audit changed code
        working-directory: examples/${name}
        env:
          FALLOW_AUDIT_BASE: \${{ github.event.pull_request.base.sha }}
        run: ${manager.name} run fallow:audit
`;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, filename), workflow, { flag: 'wx' });
}
