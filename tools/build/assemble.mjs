#!/usr/bin/env node
// Builds the playable single-file HTML from the public modules (engine/legacy) and the private
// data kept in local/ (never committed). Verifies the result against the reference SHA-256.
//   node tools/build/assemble.mjs [--modules engine/legacy] [--data local/monolith/v0.112] [--out local/build/Nova-Arena-v0.112.html] [--no-verify]
import {readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {REPO_ROOT, assertLocalPath} from '../lib/paths.mjs';

const sha = s => createHash('sha256').update(s).digest('hex');

export function loadData(dataDir) {
  const split = new Map(), mod = new Map();
  const sd = path.join(dataDir, 'data');
  if (existsSync(sd)) for (const f of readdirSync(sd)) { const m = f.match(/^data-(\d+)\./); if (m) split.set(+m[1], readFileSync(path.join(sd, f), 'utf8')); }
  const md = path.join(dataDir, 'modules-data');
  if (existsSync(md)) for (const f of readdirSync(md)) { const m = f.match(/^([0-9a-f]{12})\.txt$/); if (m) mod.set(m[1], readFileSync(path.join(md, f), 'utf8')); }
  return {split, mod};
}

/** Apply a patch layer (engine/patches/<v>/manifest.json): inserted modules and private data overrides. */
export function applyPatches(man, patchFile, data, root = REPO_ROOT) {
  const layer = JSON.parse(readFileSync(patchFile, 'utf8')), applied = [];
  if (layer.baseReference !== man.source_sha256) throw new Error('patch layer targets a different base');
  const extra = new Map();
  for (const p of layer.patches) {
    if (p.kind === 'insert-modules') {
      const block = man.blocks.find(b => b.modules), at = block.modules.indexOf(p.after);
      if (at < 0) throw new Error(`patch ${p.id}: module ${p.after} not found`);
      block.modules.splice(at + 1, 0, ...p.files.map(f => { extra.set(f, readFileSync(path.join(root, f), 'utf8')); return f; }));
    } else if (p.kind === 'data-override') {
      const d = man.splitData.find(x => x.name === p.splitData);
      if (!d) throw new Error(`patch ${p.id}: unknown data ${p.splitData}`);
      const f = path.join(root, p.output.replace('{id}', d.id));
      if (!existsSync(f)) throw new Error(`patch ${p.id}: missing ${p.output.replace('{id}', d.id)} — run: ${p.generator}`);
      data.split.set(d.id, readFileSync(f, 'utf8'));
    } else throw new Error(`patch ${p.id}: unknown kind ${p.kind}`);
    applied.push(p.id);
  }
  return {extra, applied, version: layer.version};
}

export function assemble(modulesDir, data, {check = true, patches = null} = {}) {
  const man = JSON.parse(readFileSync(path.join(modulesDir, 'manifest.json'), 'utf8'));
  const layer = patches ? applyPatches(man, patches, data) : {extra: new Map(), applied: []};
  const missing = [];
  const fill = code => code
    .replace(/\/\*@nap:d-([0-9a-f]{12})@\*\/0/g, (_, id) => data.mod.get(id) ?? (missing.push(`module-data ${id}`), ''))
    .replace(/\/\*@nap:literal-(\d+)@\*\/0|@nap:data-uri-(\d+)@/g, (_, a, b) => data.split.get(+(a ?? b)) ?? (missing.push(`split-data ${a ?? b}`), ''));
  const blocks = man.blocks.map(b => b.modules ? b.modules.map(f => layer.extra.get(f) ?? readFileSync(path.join(modulesDir, f), 'utf8')).join('') : readFileSync(path.join(modulesDir, b.file), 'utf8'));
  if (check) for (const m of man.modules) { const s = readFileSync(path.join(modulesDir, m.file), 'utf8'); if (sha(s) !== m.sha256) throw new Error(`module edited since manifest: ${m.file} (re-run with --no-verify for development builds)`); }
  const html = fill(readFileSync(path.join(modulesDir, 'index.template.html'), 'utf8').replace(/@nap:(script|style)-(\d+)@/g, (_, t, i) => blocks[man.blocks.findIndex(b => b.index === +i)]));
  const out = html;
  if (missing.length) throw new Error(`missing local data: ${[...new Set(missing)].slice(0, 10).join(', ')}`);
  return {html: out, sha256: sha(out), reference: man.source_sha256, patches: layer.applied};
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  const modules = opt('--modules', path.join(REPO_ROOT, 'engine', 'legacy')), dataDir = opt('--data', path.join(REPO_ROOT, 'local', 'monolith', 'v0.112'));
  const out = assertLocalPath(opt('--out', path.join(REPO_ROOT, 'local', 'build', 'Nova-Arena-v0.112.html')));
  const verify = !a.includes('--no-verify');
  const data = loadData(dataDir);
  // --override <split-data-id>=<file>: replace a private data block (e.g. integration output); implies --no-verify of the final SHA
  const overrides = a.flatMap((x, i) => x === '--override' ? [a[i + 1]] : []);
  for (const o of overrides) { const [id, f] = o.split('='); if (!data.split.has(+id)) throw new Error(`unknown split data id ${id}`); data.split.set(+id, readFileSync(f, 'utf8')); }
  const patches = opt('--patches', null);
  const r = assemble(modules, data, {check: verify, patches});
  if (verify && !overrides.length && !patches && r.sha256 !== r.reference) { console.error(`sha256 ${r.sha256} != reference ${r.reference}`); process.exit(1); }
  mkdirSync(path.dirname(out), {recursive: true}); writeFileSync(out, r.html);
  console.log(JSON.stringify({out, bytes: Buffer.byteLength(r.html), sha256: r.sha256, identicalToReference: r.sha256 === r.reference, overrides, patches: r.patches}));
}
