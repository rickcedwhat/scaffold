import { TextDecoder } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { parseDocument } from 'yaml';

const MAX_BYTES = 256 * 1024;

// Only ENOENT means absent. Avoid following links or blocking on pipes.
function read(root, name) {
  const file = path.join(root, name);
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error('Unavailable input');
  const fd = fs.openSync(
    file,
    fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
  );
  try {
    // A file can grow after lstat. Probe one byte past the limit, even after short reads.
    const bytes = new Uint8Array(MAX_BYTES + 1);
    let size = 0;
    while (size <= MAX_BYTES) {
      const count = fs.readSync(fd, bytes, size, bytes.length - size, null);
      if (!count) break;
      size += count;
    }
    if (size > MAX_BYTES) throw new Error('Unavailable input');
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size));
  } finally {
    fs.closeSync(fd);
  }
}

// Consume multiline quoted values before considering another assignment.
function names(text) {
  const keys = new Set();
  let quote;
  for (const line of text.split(/\r\n?|\n/)) {
    let start = 0;
    if (!quote) {
      if (/^\s*(#|$)/.test(line)) continue;
      const match = /^\s*(?:export\s+)?([A-Za-z_][\w.-]*)\s*=\s*/.exec(line);
      if (!match) throw new Error('Unsupported assignment');
      keys.add(match[1]);
      start = match[0].length;
      if (!['"', "'", '`'].includes(line[start])) continue;
      quote = line[start++];
    }
    for (let i = start; i < line.length; i++) {
      if (line[i] === '\\') i++;
      else if (line[i] === quote) {
        if (!/^\s*(#.*)?$/.test(line.slice(i + 1))) throw new Error('Unsupported quoting');
        quote = undefined;
        break;
      }
    }
  }
  if (quote) throw new Error('Incomplete assignment');
  return keys;
}

function compare(root) {
  try {
    const template = read(root, '.env.example');
    if (template === null) return { state: 'no-template' };
    const expected = names(template);
    const actual = new Set([
      ...names(read(root, '.env') ?? ''),
      ...names(read(root, '.env.local') ?? ''),
    ]);
    const missing = [...expected].filter((key) => !actual.has(key)).sort();
    return {
      state: 'compared',
      total: expected.size,
      present: expected.size - missing.length,
      missing,
    };
  } catch {
    return { state: 'unavailable' };
  }
}

function provider(kind, folder) {
  return {
    kind,
    path: typeof folder === 'string' && /^\/[\w./-]*$/.test(folder) ? 'explicit' : 'unknown',
    verification: kind === 'none' ? 'not-applicable' : 'unverified',
  };
}

function discover(root) {
  try {
    const yaml = read(root, '.infisical.yaml');
    const json = yaml === null ? read(root, '.infisical.json') : null;
    const manifest = JSON.parse(read(root, 'package.json') ?? '{}');
    const dev = manifest.scripts?.dev ?? '';
    if (yaml === null && json === null) {
      return provider(
        Object.values(manifest.scripts ?? {}).some((script) => /\binfisical\b/i.test(script))
          ? 'unknown'
          : 'none',
      );
    }
    let id, folder;
    if (yaml !== null) {
      const doc = parseDocument(yaml, {
        logLevel: 'silent',
        prettyErrors: false,
      });
      if (doc.errors.length) return provider('unavailable');
      if (doc.warnings.length) return provider('unknown');
      const settings = doc.toJS({ maxAliasCount: 0 })?.['secrets-management'];
      id = settings?.['project-id'];
      folder = settings?.['secret-path'] ?? settings?.['default-secret-path'];
    } else {
      const config = JSON.parse(json);
      id = config?.workspaceId;
      folder = config?.defaultSecretPath;
    }
    if (typeof id !== 'string' || !id.trim()) return provider('unknown');
    if (/\binfisical\b/i.test(dev)) {
      // Only a recognized invocation can safely inherit the configured folder.
      const run =
        /^infisical\s+(?:secrets-manager\s+)?run\s+(?:--path(?:=|\s+)(\/[\w./-]*)\s+)?(?:--silent\s+)?--\s+vite$/.exec(
          dev,
        );
      folder = run ? (run[1] ?? folder) : undefined;
    }
    return provider('infisical', folder);
  } catch {
    return provider('unavailable');
  }
}

export function doctor(root) {
  let valid;
  try {
    valid = fs.statSync(root).isDirectory();
  } catch {
    valid = false;
  }
  return {
    version: 1,
    local: valid ? compare(root) : { state: 'unavailable' },
    provider: valid ? discover(root) : provider('unavailable'),
    runtime: 'unknown',
  };
}

export function describeReport({ local, provider, runtime }) {
  const coverage =
    local.state === 'compared'
      ? local.present +
        '/' +
        local.total +
        ' present. Absent locally: ' +
        (local.missing.join(', ') || 'none')
      : local.state;
  return [
    'Local files: ' + coverage,
    'Provider: ' + provider.kind + ' (' + provider.verification + '), folder: ' + provider.path,
    'Runtime coverage: ' + runtime,
  ].join('\n');
}
