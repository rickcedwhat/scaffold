import { TextDecoder } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';

const MAX_BYTES = 256 * 1024;

// Only ENOENT means absent. Avoid following links or blocking on pipes.
export function read(root, name) {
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
export function names(text) {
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
