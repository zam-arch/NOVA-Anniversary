#!/usr/bin/env node
// Publication guard for the public repo (AGENTS.md): blocks original resources, derived binaries,
// embedded data blobs, private paths and credentials before they reach GitHub.
//   node tools/guard/publish-guard.mjs            # scans git-tracked + staged files
//   node tools/guard/publish-guard.mjs <files...>
import {readFileSync, statSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {REPO_ROOT} from '../lib/paths.mjs';

export const FORBIDDEN_EXT = /\.(ipa|apk|obb|bdae|btex|pack|lvl|col|cff|wav|ogg|mp3|caf|pvr|webp|png|tga|dds|zip|gz|npz|bin|so|dylib|exe|dll|jks|keystore|pem|p12)$/i;
// Images committed on purpose (screenshots of our own UI). Each needs a reason.
export const ALLOWED_BINARIES = new Map([['docs/images/menu-anniversary.jpg', 'captura del menú propio aprobado (README)']]);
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

export function scanFile(rel, root = REPO_ROOT) {
  const p = path.join(root, rel), findings = [];
  let st; try { st = statSync(p); } catch { return findings; }
  if (ALLOWED_BINARIES.has(rel.split(path.sep).join('/'))) return findings;
  if (FORBIDDEN_EXT.test(rel)) return [{file: rel, rule: 'forbidden-extension'}];
  if (/\.(jpe?g|gif|bmp|ttf|otf|woff2?)$/i.test(rel)) return [{file: rel, rule: 'unlisted-binary'}];
  if (st.size > MAX_TEXT_BYTES) findings.push({file: rel, rule: 'oversized', bytes: st.size});
  const buf = readFileSync(p);
  if (buf.subarray(0, 8000).includes(0)) return [...findings, {file: rel, rule: 'binary-content'}];
  for (const f of scanText(buf.toString('utf8'), rel)) findings.push({file: rel, ...f});
  return findings;
}

export function trackedFiles(root = REPO_ROOT) {
  const git = args => execFileSync('git', ['-C', root, ...args], {encoding: 'utf8'}).split('\0').filter(Boolean);
  return [...new Set([...git(['ls-files', '-z']), ...git(['diff', '--cached', '--name-only', '-z']), ...git(['ls-files', '--others', '--exclude-standard', '-z'])])];
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const files = process.argv.length > 2 ? process.argv.slice(2) : trackedFiles();
  const findings = files.flatMap(f => scanFile(f));
  for (const f of findings) console.error(`✗ ${f.file}${f.line ? ':' + f.line : ''} ${f.rule}`);
  console.log(`publish-guard: ${files.length} files, ${findings.length} findings`);
  process.exit(findings.length ? 1 : 0);
}
