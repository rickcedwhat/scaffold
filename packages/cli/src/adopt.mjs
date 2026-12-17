import fs from 'node:fs';
import { discoverProvider } from './doctor.mjs';
import { names, read } from './env-files.mjs';

const sources = ['.env', '.env.local'];

function inventory(root) {
  try {
    const otherFiles = fs
      .readdirSync(root)
      .filter(
        (name) => name.startsWith('.env.') && !sources.includes(name) && name !== '.env.example',
      ).length;
    const keys = new Set();
    const overlaps = new Set();
    const files = {};
    for (const file of sources) {
      const text = read(root, file);
      if (text === null) continue;
      const found = names(text);
      files[file] = found.size;
      for (const key of found) {
        if (keys.has(key)) overlaps.add(key);
        keys.add(key);
      }
    }
    const template = read(root, '.env.example');
    const expected = template === null ? null : names(template);
    const matched = expected ? [...keys].filter((key) => expected.has(key)).length : null;
    return {
      state: 'scanned',
      files,
      distinct: keys.size,
      overlaps: overlaps.size,
      otherFiles,
      template: expected
        ? { total: expected.size, matched, undocumented: keys.size - matched }
        : null,
    };
  } catch {
    return { state: 'unavailable' };
  }
}

const guidance = {
  unavailable: 'Check project access and input format before planning an import.',
  'review-provider': 'Confirm the existing provider configuration before linking.',
  linked: 'Verify the existing Infisical destination before importing.',
  'review-files': 'Review overlapping assignments and excluded files locally.',
  empty: 'No assignments found in the supported local files.',
  'review-keys': 'Review which local keys belong in Infisical before linking.',
};

function nextStep(local, provider) {
  if (local.state === 'unavailable' || provider.kind === 'unavailable') return 'unavailable';
  if (provider.kind === 'unknown') return 'review-provider';
  if (provider.kind === 'infisical') return 'linked';
  if (local.overlaps || local.otherFiles) return 'review-files';
  return local.distinct ? 'review-keys' : 'empty';
}

export function previewAdoption(root) {
  const local = inventory(root);
  const provider = discoverProvider(root);
  return {
    version: 1,
    preview: true,
    local,
    provider,
    runtime: 'unknown',
    next: nextStep(local, provider),
  };
}

export function describeAdoption({ local, provider, next }) {
  const lines = ['Offline adoption preview. No changes made.'];
  if (local.state === 'scanned') {
    for (const file of sources) lines.push(file + ': ' + (local.files[file] ?? 'absent'));
    lines.push('Distinct keys: ' + local.distinct + '. In both files: ' + local.overlaps);
    lines.push('Other .env.* entries excluded: ' + local.otherFiles);
    const t = local.template;
    lines.push(
      t
        ? 'Template matches: ' + t.matched + '/' + t.total + '. Undocumented: ' + t.undocumented
        : 'No .env.example found.',
    );
  } else {
    lines.push('Local inventory unavailable.');
  }
  lines.push(
    'Provider: ' + provider.kind + ' (' + provider.verification + '). Folder: ' + provider.path,
  );
  lines.push('Runtime coverage: unknown', guidance[next]);
  return lines.join('\n');
}
