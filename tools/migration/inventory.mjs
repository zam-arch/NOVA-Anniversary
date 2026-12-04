#!/usr/bin/env node
// Migration inventory: compares the local v0.112 transfer package (ZIP + MANIFEST.json) with the
// public repo, classifies every file and flags publication risks. Reads the ZIP directly.
//   node tools/migration/inventory.mjs <transfer.zip> [--json out.json] [--md out.md]
import {readFileSync, writeFileSync, readdirSync, statSync} from 'node:fs';
import path from 'node:path';
import {openZip, sha256} from '../lib/zip.mjs';
import {REPO_ROOT} from '../lib/paths.mjs';
import {scanText} from '../guard/publish-guard.mjs';

export const CATEGORIES = [
  ['online', /^base-v0\.105\/online\//],
  ['docs', /\.md$/],
  ['qa-browser', /\/((qa|test)[\w-]*-?(browser|render|visual|ui|framing|gles)[\w-]*|render\d+[\w-]*)\.py$/],
  ['qa', /\/(qa|test|probe)[\w-]*\.(py|cjs|mjs)$/],
  ['build-patch', /\/(build\d*|upgrade\d*|integrate\d*|apply\d*|merge\d*|repair\d*|make\d*[\w-]*)\.py$/],
  ['recovery', /\/(recover|recovery|extract|inspect|bake|audit|compare|generate|probe|verify|morph|strings|skin56-fixtures)[\w-]*\.py$/],
  ['native', /\.c$/],
  ['runtime', /\.js$/],
  ['meta', /(MANIFEST\.json|package\.json|sha256\.txt)$/],
];
export const classify = p => (CATEGORIES.find(([, re]) => re.test(p)) ?? ['other'])[0];

function repoFiles(root) {
  const out = [];
  (function walk(d) {
    for (const f of readdirSync(d)) {
      if (['.git', 'node_modules', 'local', 'private'].includes(f)) continue;
      const p = path.join(d, f);
      statSync(p).isDirectory() ? walk(p) : out.push(path.relative(root, p));
    }
  })(root);
  return out;
}

/** Leading comment says "Extracted from v0.112 X.js" → link repo file to its origin. */
function declaredOrigin(text) { return text.match(/Extracted from v0\.\d+ ([\w.-]+\.js)/)?.[1] ?? null; }

export function inventory(zipBytes, root = REPO_ROOT) {
  const zip = openZip(zipBytes), manifest = JSON.parse(new TextDecoder().decode(zip.read('MANIFEST.json')));
  const repo = repoFiles(root).map(p => { const b = readFileSync(path.join(root, p)); return {path: p, sha256: sha256(b), base: path.basename(p), origin: declaredOrigin(b.toString('utf8', 0, 300))}; });
  const repoBySha = new Map(repo.map(r => [r.sha256, r])), repoByBase = new Map(repo.map(r => [r.base, r]));
  const rows = [], integrity = {checked: 0, mismatched: [], missing: []};
  for (const src of manifest.sources) {
    if (!zip.has(src.path)) { integrity.missing.push(src.path); continue; }
    const bytes = zip.read(src.path), h = sha256(bytes); integrity.checked++;
    if (h !== src.sha256 || bytes.length !== src.bytes) integrity.mismatched.push(src.path);
    const base = path.basename(src.path), same = repoBySha.get(h), byName = repoByBase.get(base), derived = repo.find(r => r.origin === base);
    const text = /\.(js|mjs|cjs|py|md|json|txt|c|html)$/.test(base) ? new TextDecoder().decode(bytes) : '';
    const risks = text ? scanText(text, src.path).map(f => f.rule) : ['binary'];
    rows.push({path: src.path, bytes: src.bytes, category: classify(src.path),
      repo: same ? {status: 'identical', path: same.path} : byName ? {status: 'same-name-differs', path: byName.path} : derived ? {status: 'derived', path: derived.path} : {status: 'missing'},
      risks: [...new Set(risks)]});
  }
  const referenced = new Set();
  for (const r of rows) if (/\.py$/.test(r.path)) {
    const t = new TextDecoder().decode(zip.read(r.path));
    for (const m of t.matchAll(/['"]([\w.-]+\.(?:html|js))['"]/g)) referenced.add(m[1]);
  }
  const have = new Set(rows.map(r => path.basename(r.path)));
  const missingInputs = [...referenced].filter(n => !have.has(n) && !/^Nova-Arena-v/.test(n)).sort();
  const by = (k) => rows.reduce((o, r) => { const key = typeof k === 'function' ? k(r) : r[k]; o[key] = (o[key] ?? 0) + 1; return o; }, {});
  return {
    package: {version: manifest.version, sources: manifest.sources.length, local_artifacts: manifest.local_artifacts},
    integrity, repo: repo.map(({path, sha256}) => ({path, sha256})),
    summary: {byCategory: by('category'), byRepoStatus: by(r => r.repo.status), withRisks: rows.filter(r => r.risks.length).length},
    missingBuildInputs: missingInputs, rows,
  };
}

export function toMarkdown(inv) {
  const L = [];
  L.push('| Categoría | Archivos | En repo (idéntico/derivado) | Con alertas de publicación |', '|---|---:|---:|---:|');
  const cats = Object.keys(inv.summary.byCategory).sort();
  for (const c of cats) {
    const rs = inv.rows.filter(r => r.category === c);
    L.push(`| ${c} | ${rs.length} | ${rs.filter(r => r.repo.status !== 'missing').length} | ${rs.filter(r => r.risks.length).length} |`);
  }
  L.push('', '**Presentes en el repo:**', '');
  for (const r of inv.rows.filter(r => r.repo.status !== 'missing')) L.push(`- \`${r.path}\` → \`${r.repo.path}\` (${r.repo.status})`);
  L.push('', '**Entradas de compilación referenciadas que no están en el paquete:** ' + (inv.missingBuildInputs.map(n => `\`${n}\``).join(', ') || 'ninguna'));
  L.push('', '**Archivos con alertas de publicación:**', '');
  for (const r of inv.rows.filter(r => r.risks.length)) L.push(`- \`${r.path}\`: ${r.risks.join(', ')}`);
  return L.join('\n') + '\n';
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2), opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  const inv = inventory(readFileSync(args[0]));
  if (opt('--json')) writeFileSync(opt('--json'), JSON.stringify(inv, null, 1));
  if (opt('--md')) writeFileSync(opt('--md'), toMarkdown(inv));
  console.log(JSON.stringify({package: inv.package.version, integrity: {checked: inv.integrity.checked, mismatched: inv.integrity.mismatched.length, missing: inv.integrity.missing.length}, ...inv.summary, missingBuildInputs: inv.missingBuildInputs}, null, 1));
}
