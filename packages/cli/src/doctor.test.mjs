import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { it, expect, afterEach, beforeEach, vi } from 'vitest';
import { doctor } from './doctor.mjs';

const fixtures = JSON.parse(
  fs.readFileSync(new URL('../doctor-fixtures.json', import.meta.url), 'utf8'),
);
const bin = fileURLToPath(new URL('../bin/scaffold.mjs', import.meta.url));
let root;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'doctor-'));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function invoke(...args) {
  const result = spawnSync(process.execPath, [bin, 'env', 'doctor', ...args], {
    cwd: root,
    encoding: 'utf8',
  });
  expect(result.stdout + result.stderr).not.toContain('SENTINEL');
  return result;
}

it.each(fixtures)('inspects $name offline', ({ files, expected }) => {
  for (const [name, data] of Object.entries(files)) {
    const file = path.join(root, name);
    if (data === null) fs.mkdirSync(file);
    else fs.writeFileSync(file, data);
  }
  const snapshot = () =>
    fs.readdirSync(root).map((name) => {
      const file = path.join(root, name);
      const stat = fs.statSync(file);
      return [name, stat.mtimeMs, stat.isFile() && fs.readFileSync(file, 'utf8')];
    });
  const before = snapshot();
  const result = invoke(root, '--json');
  expect(result.status).toBe(0);
  expect(result.stderr).toBe('');
  expect(JSON.parse(result.stdout)).toEqual(expected);
  expect(invoke().stdout).toContain('Runtime coverage: unknown');
  expect(snapshot()).toEqual(before);
});

it('does not trust scripts alone or infer dynamic paths', () => {
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({
      scripts: { dev: 'infisical run --path=$TOKEN_SENTINEL -- vite' },
    }),
  );
  expect(doctor(root).provider.kind).toBe('unknown');
  fs.writeFileSync(path.join(root, '.infisical.json'), '{"workspaceId":"test"}');
  expect(doctor(root).provider.path).toBe('unknown');
  fs.writeFileSync(path.join(root, '.infisical.yaml'), 'invalid: !TOKEN_SENTINEL value');
  expect(invoke('--json').stdout).toContain('"kind":"unknown"');
  expect(invoke('--TOKEN_SENTINEL').status).toBe(1);
});

it('rejects linked template files and inaccessible roots', () => {
  fs.symlinkSync('missing', path.join(root, '.env.example'));
  expect(doctor(root).local.state).toBe('unavailable');
  expect(doctor(path.join(root, 'missing')).provider.kind).toBe('unavailable');
});

it('reports YAML syntax errors without echoing the input', () => {
  fs.writeFileSync(path.join(root, '.infisical.yaml'), 'secrets-management: [TOKEN_SENTINEL');
  const result = invoke('--json');
  expect(result.stderr).toBe('');
  expect(JSON.parse(result.stdout).provider.kind).toBe('unavailable');
});

it.each(['--help', '-h'])('treats %s after -- as a directory', (flag) => {
  fs.mkdirSync(path.join(root, flag));
  fs.writeFileSync(path.join(root, flag, '.env.example'), 'A=');
  expect(invoke(flag).stdout).toContain('Usage:');
  expect(JSON.parse(invoke('--json', '--', flag).stdout).local.total).toBe(1);
});

it('accepts exactly 256 KiB and rejects growth after the size check', () => {
  const file = path.join(root, '.env.example');
  fs.writeFileSync(file, 'A='.padEnd(256 * 1024, 'x'));
  expect(doctor(root).local.state).toBe('compared');
  const open = fs.openSync;
  const spy = vi.spyOn(fs, 'openSync').mockImplementationOnce((...args) => {
    fs.appendFileSync(file, 'x');
    return open(...args);
  });
  try {
    expect(doctor(root).local.state).toBe('unavailable');
    expect(fs.statSync(file).size).toBe(256 * 1024 + 1);
  } finally {
    spy.mockRestore();
  }
});

it.each([
  ['infisical secrets-manager run -- vite', '/demo', 'explicit'],
  ['infisical run --silent -- vite', '/demo', 'explicit'],
  ['infisical secrets-manager run --path=/override -- vite', '$DYNAMIC', 'explicit'],
  ['infisical run --path=$DYNAMIC -- vite', '/demo', 'unknown'],
  ['infisical run -- vite && echo done', '/demo', 'unknown'],
])('resolves folder evidence for %s', (dev, folder, expected) => {
  fs.writeFileSync(
    path.join(root, '.infisical.yaml'),
    'secrets-management:\n  project-id: test\n  secret-path: ' + folder,
  );
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { dev } }));
  expect(doctor(root)).toMatchObject({
    provider: { kind: 'infisical', path: expected },
    runtime: 'unknown',
  });
});
