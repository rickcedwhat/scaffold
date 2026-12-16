import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { it, expect, afterEach, beforeEach } from 'vitest';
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
