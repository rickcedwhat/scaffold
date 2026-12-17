import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { it, expect, afterEach, beforeEach } from 'vitest';
import { previewAdoption } from './adopt.mjs';

const bin = fileURLToPath(new URL('../bin/scaffold.mjs', import.meta.url));
let root;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'adopt-'));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function write(name, data) {
  fs.writeFileSync(path.join(root, name), data);
}

function invoke(...args) {
  const result = spawnSync(process.execPath, [bin, 'env', 'adopt', ...args], {
    cwd: root,
    encoding: 'utf8',
  });
  expect(result.stdout + result.stderr).not.toContain('SENTINEL');
  return result;
}

it('previews an external project without a template or disclosing key names', () => {
  write('.env', 'PRIVATE_SENTINEL=VALUE_SENTINEL\nEMPTY=\nEMPTY=\n');
  write('.env.local', 'EMPTY=override\nOTHER_SENTINEL="text\nFAKE=1\n"');
  write('.env.production.SENTINEL', 'invalid');
  write('package.json', JSON.stringify({ scripts: { dev: 'touch SENTINEL' } }));
  const snapshot = () =>
    fs.readdirSync(root).map((name) => {
      const file = path.join(root, name);
      return [name, fs.statSync(file).mtimeMs, fs.readFileSync(file, 'utf8')];
    });
  const before = snapshot();
  const result = invoke('--json', root);
  expect(result.status).toBe(0);
  expect(result.stderr).toBe('');
  expect(JSON.parse(result.stdout)).toEqual({
    version: 1,
    preview: true,
    runtime: 'unknown',
    next: 'review-files',
    local: {
      state: 'scanned',
      files: { '.env': 2, '.env.local': 2 },
      distinct: 3,
      overlaps: 1,
      otherFiles: 1,
      template: null,
    },
    provider: { kind: 'none', path: 'unknown', verification: 'not-applicable' },
  });
  expect(invoke().stdout).toContain('No .env.example found');
  expect(snapshot()).toEqual(before);
});

it('separates template coverage from existing provider evidence', () => {
  expect(previewAdoption(root).next).toBe('empty');
  write('.env.example', 'A=\nB=');
  write('.env', 'A=\nPRIVATE_SENTINEL=x');
  expect(previewAdoption(root)).toMatchObject({
    next: 'review-keys',
    local: { template: { total: 2, matched: 1, undocumented: 1 } },
  });
  write('package.json', '{"scripts":{"dev":"infisical run -- vite"}}');
  expect(previewAdoption(root).next).toBe('review-provider');
  write(
    '.infisical.yaml',
    'secrets-management:\n  project-id: ID_SENTINEL\n  secret-path: /PATH_SENTINEL',
  );
  expect(JSON.parse(invoke('--json').stdout)).toMatchObject({
    next: 'linked',
    provider: { kind: 'infisical', path: 'explicit', verification: 'unverified' },
  });
});

it('rejects write flags, malformed files and symlinks without raw errors', () => {
  expect(invoke('--apply=SENTINEL').status).toBe(1);
  write('.env', 'TOKEN_SENTINEL="unterminated');
  expect(JSON.parse(invoke('--json').stdout).local).toEqual({ state: 'unavailable' });
  write('.env', 'A=');
  fs.symlinkSync('.env', path.join(root, '.env.local'));
  expect(previewAdoption(root).next).toBe('unavailable');
  expect(previewAdoption(path.join(root, 'missing')).next).toBe('unavailable');
});
