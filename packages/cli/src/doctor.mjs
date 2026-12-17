import fs from 'node:fs';
import { parseDocument } from 'yaml';
import { names, read } from './env-files.mjs';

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

export function discoverProvider(root) {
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
    provider: valid ? discoverProvider(root) : provider('unavailable'),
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
