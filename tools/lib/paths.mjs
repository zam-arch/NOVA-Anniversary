// Guards that keep proprietary-derived output inside ignored local/ directories.
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PRIVATE_DIRS = ['local', 'private', 'assets', 'originals', 'extracted']; // mirrors .gitignore

/** Throws unless `p` is outside the repository or inside one of its ignored private directories. */
export function assertLocalPath(p) {
  const abs = path.resolve(p), rel = path.relative(REPO_ROOT, abs);
  const inside = rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  if (!inside) return abs;
  const top = rel.split(path.sep)[0];
  if (!PRIVATE_DIRS.includes(top)) throw new Error(`refusing to write derived data inside the public repo: ${rel || '.'} (use local/)`);
  return abs;
}
