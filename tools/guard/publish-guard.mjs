#!/usr/bin/env node
// Publication guard for the public repo (AGENTS.md): blocks original resources, derived binaries,
// embedded data blobs, private paths and credentials before they reach GitHub.
// Scans BOTH what would be committed (the staged blob in the Git index) and the working-tree copy,
// so staging forbidden data and then replacing the file on disk does not slip through.
//   node tools/guard/publish-guard.mjs            # index + working tree of tracked/staged/untracked files
//   node tools/guard/publish-guard.mjs --staged   # index only (pre-commit hook)
import {readFileSync, existsSync, lstatSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {REPO_ROOT} from '../lib/paths.mjs';

export const FORBIDDEN_EXT = /\.(ipa|apk|obb|bdae|btex|pack|lvl|col|cff|wav|ogg|mp3|caf|pvr|webp|png|tga|dds|zip|gz|npz|bin|so|dylib|exe|dll|jks|keystore|pem|p12)$/i;
// Binaries committed on purpose (screenshots of our own UI), pinned by SHA-256.
export const ALLOWED_BINARIES = new Map([
  ['docs/images/menu-anniversary.jpg', {sha256: '07519aa46ad266e3ffd0f1821d36669ef0db8befbcda6cd78ab83f663c8ae510', reason: 'captura del menú propio aprobado (README)'}],
]);
export const MAX_TEXT_BYTES = 512 * 1024;
const RULES = [
  ['embedded-base64', /[A-Za-z0-9+/]{2048,}={0,2}/],
  ['data-uri', /data:(?:image|audio|application|font)\/[\w.+-]+;base64,[A-Za-z0-9+/]{256}/],
  ['private-path', /(?:[A-Za-z]:\\\\?Users\\|\/Users\/[\w.-]+\/|\/home\/(?!user\b)[\w.-]+\/|\/mnt\/data\b)/],
  ['secret', /(?:-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9]{32,})/],
  ['monolith-assets', /const\s+ASSETS\s*=\s*[{[]/],
  ['numeric-dump', /(?:-?\d+\.\d{4,},){400,}/],
];

/** Scan one text; returns [{rule, line}] (line is 1-based). */
export function scanText(text, name = '') {
  const out = [];
  for (const [rule, re] of RULES) {
    if (rule === 'private-path' && /publish-guard/.test(name)) continue;
    const m = re.exec(text);
    if (m) out.push({rule, line: text.slice(0, m.index).split('\n').length});
  }
  return out;
}

/** Scan one blob (Buffer) published at repo-relative path `rel`. */
export function scanBlob(rel, buf, source = 'worktree') {
  const key = rel.split(path.sep).join('/'), tag = f => ({file: rel, source, ...f});
  const allowed = ALLOWED_BINARIES.get(key);
  if (allowed) {
    const h = createHash('sha256').update(buf).digest('hex');
    return h === allowed.sha256 ? [] : [tag({rule: 'allowlisted-binary-changed', sha256: h})];
  }
  if (FORBIDDEN_EXT.test(rel)) return [tag({rule: 'forbidden-extension'})];
  if (/\.(jpe?g|gif|bmp|ttf|otf|woff2?)$/i.test(rel)) return [tag({rule: 'unlisted-binary'})];
  const findings = [];
  if (buf.length > MAX_TEXT_BYTES) findings.push(tag({rule: 'oversized', bytes: buf.length}));
  if (buf.subarray(0, 8000).includes(0)) return [...findings, tag({rule: 'binary-content'})];
  for (const f of scanText(buf.toString('utf8'), rel)) findings.push(tag(f));
  return findings;
}

const git = (root, args, opts = {}) => execFileSync('git', ['-C', root, ...args], {maxBuffer: 1 << 30, ...opts});
const zlist = out => out.toString('utf8').split('\0').filter(Boolean);

/** Paths that are or would be published: index entries, staged changes, untracked non-ignored files. */
export function candidatePaths(root = REPO_ROOT) {
  return [...new Set([...zlist(git(root, ['ls-files', '-z', '--cached'])), ...zlist(git(root, ['ls-files', '-z', '--others', '--exclude-standard']))])];
}

/** Content of `rel` in the Git index, or null when not staged/tracked. */
export function indexBlob(root, rel) {
  const entry = zlist(git(root, ['ls-files', '-z', '-s', '--', rel]))[0];
  if (!entry) return null;
  const [meta] = entry.split('\t'), [, oid] = meta.split(' ');
  return git(root, ['cat-file', 'blob', oid]);
}

export function scanRepo(root = REPO_ROOT, {staged = false, files = null} = {}) {
  const findings = [];
  for (const rel of files ?? candidatePaths(root)) {
    const idx = indexBlob(root, rel);
    if (idx) findings.push(...scanBlob(rel, idx, 'index'));
    if (staged) continue;
    const p = path.join(root, rel);
    if (existsSync(p) && lstatSync(p).isFile()) {
      const wt = readFileSync(p);
      if (!idx || !wt.equals(idx)) findings.push(...scanBlob(rel, wt, 'worktree'));
    }
  }
  return findings;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2), staged = args.includes('--staged'), files = args.filter(a => !a.startsWith('--'));
  const list = files.length ? files : candidatePaths();
  const findings = scanRepo(REPO_ROOT, {staged, files: list});
  for (const f of findings) console.error(`✗ ${f.file}${f.line ? ':' + f.line : ''} [${f.source}] ${f.rule}`);
  console.log(`publish-guard: ${list.length} files, ${findings.length} findings`);
  process.exit(findings.length ? 1 : 0);
}
