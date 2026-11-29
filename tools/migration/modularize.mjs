#!/usr/bin/env node
// Phase 2 of the monolith migration: turn the split v0.112 engine script into ordered source modules.
//   node tools/migration/modularize.mjs <local/monolith/v0.112> <engine/legacy> [--data-threshold 2048]
// - Parses the main script with acorn and cuts it at top-level statement boundaries.
// - Extracts every remaining pure-data literal (object/array/string/template without functions,
//   >= threshold bytes) to local data files, leaving a marker (/*@nap:d-<sha12>@*/0).
// - Groups consecutive statements by subsystem (name prefix of the version-suffixed identifiers:
//   graphics35 → graphics) and writes NNN-subsystem.js plus manifest.json in execution order.
// Classic-script semantics are preserved because the build concatenates modules back into ONE
// script (tools/build/assemble.mjs) and checks the SHA-256 of the rebuilt HTML against the original.
import {readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, existsSync} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {parse} from 'acorn';
import {segmentScript} from './segment.mjs';
import {assertLocalPath} from '../lib/paths.mjs';

const sha = s => createHash('sha256').update(s).digest('hex');

/** Find pure-data literal nodes (no functions/identifiers except true/false/null/undefined/NaN/Infinity). */
export function findPureData(code, threshold) {
  const ast = parse(code, {ecmaVersion: 'latest', sourceType: 'script'});
  const out = [];
  const pure = n => {
    switch (n.type) {
      case 'Literal': return true;
      case 'TemplateLiteral': return n.expressions.length === 0;
      case 'ArrayExpression': return n.elements.every(e => e === null || pure(e));
      case 'ObjectExpression': return n.properties.every(p => p.type === 'Property' && !p.computed && p.kind === 'init' && !p.method && pure(p.value));
      case 'UnaryExpression': return (n.operator === '-' || n.operator === '+') && n.argument.type === 'Literal';
      case 'Identifier': return ['undefined', 'NaN', 'Infinity'].includes(n.name);
      default: return false;
    }
  };
  (function walk(n) {
    if (!n || typeof n.type !== 'string') return;
    if (['ObjectExpression', 'ArrayExpression', 'Literal', 'TemplateLiteral'].includes(n.type) && n.end - n.start >= threshold && pure(n)) {
      // strings: only if they look like data (base64, long numbers) rather than UI text / code
      const isStr = n.type === 'Literal' || n.type === 'TemplateLiteral';
      if (!isStr || /^[`'"](?:data:|[A-Za-z0-9+/=]{256})/.test(code.slice(n.start, n.start + 300)) || /^[`'"][\s\S]*[\d.,\s-]{512}/.test(code.slice(n.start, n.end))) { out.push({start: n.start, end: n.end}); return; }
    }
    for (const k in n) { const v = n[k]; if (k === 'type' || k === 'start' || k === 'end') continue; if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') walk(v); }
  })(ast);
  return out.sort((a, b) => a.start - b.start);
}

// Version → subsystem label, from the v0.105–v0.112 fragment file names (transfer package).
export const VERSION_LABELS = {6: 'upgrade06', 7: 'input', 8: 'physics', 9: 'gameplay', 10: 'hud', 11: 'arsenal', 12: 'visual', 13: 'effects', 14: 'visual', 15: 'pistol', 16: 'reload', 17: 'menu', 19: 'upgrade19', 20: 'upgrade20', 21: 'map', 23: 'hud', 24: 'gamepad', 25: 'horde', 26: 'fiend', 27: 'arsenal', 28: 'horde', 29: 'navigation', 30: 'input', 31: 'navigation', 32: 'navigation', 33: 'fiend', 35: 'graphics', 36: 'gamepad', 37: 'aurora', 38: 'ui', 40: 'navigation', 43: 'online', 44: 'p2p', 46: 'marine', 47: 'p2p', 48: 'marine', 49: 'marine', 52: 'atlas', 53: 'composition', 55: 'morph', 56: 'skin', 57: 'hud', 58: 'menu', 59: 'hud', 62: 'audio', 63: 'combat', 64: 'combat', 65: 'grenade', 66: 'pickup', 67: 'powerup', 68: 'p2p', 69: 'sprint', 70: 'pistol', 71: 'locomotion', 72: 'sniper', 73: 'sniper', 74: 'sniper', 75: 'sniper', 76: 'rocket', 77: 'rocket', 78: 'plasma', 79: 'plasma', 80: 'drone', 81: 'drone', 82: 'fiend', 83: 'fiend', 84: 'camera', 86: 'camera', 87: 'arsenal', 90: 'scope', 91: 'scope', 92: 'grunt', 93: 'campaign', 94: 'menu', 96: 'menu', 97: 'scope', 98: 'campaign', 99: 'campaign', 100: 'campaign', 101: 'campaign', 102: 'campaign', 103: 'campaign', 104: 'campaign', 105: 'campaign', 106: 'resources', 107: 'audio', 108: 'campaign', 110: 'mechanism', 111: 'lifts', 112: 'characters'};

/** Patch version that introduced a statement, from its version-suffixed identifiers (graphics35 → 35). */
export function versionOf(names) {
  for (const n of names) {
    const base = n.replace(/^call:/, '').split('.')[0], m = base.match(/[A-Za-z_](\d{2,3})$/);
    if (m && +m[1] >= 6 && +m[1] <= 112) return +m[1];
  }
  return null;
}
export const subsystemOf = names => { const v = versionOf(names); return v === null ? null : `v${String(v).padStart(3, '0')}-${VERSION_LABELS[v] ?? 'patch'}`; };

export function modularize(code, {threshold = 2048} = {}) {
  const data = new Map();
  // 1. extract pure data
  let shaped = '', p = 0;
  for (const r of findPureData(code, threshold)) {
    const v = code.slice(r.start, r.end), id = sha(v).slice(0, 12);
    data.set(id, v); shaped += code.slice(p, r.start) + `/*@nap:d-${id}@*/0`; p = r.end;
  }
  shaped += code.slice(p);
  // 2. segment and group
  const segs = segmentScript(shaped), groups = [];
  let cur = null;
  for (const s of segs) {
    const key = subsystemOf(s.names) ?? cur?.key ?? 'core';
    if (!cur || cur.key !== key) { cur = {key, start: s.start, end: s.end, names: []}; groups.push(cur); }
    cur.end = s.end; cur.names.push(...s.names.filter(n => !n.startsWith('call:')));
  }
  const modules = groups.map((g, i) => ({file: `${String(i).padStart(3, '0')}-${g.key}.js`, subsystem: g.key, source: shaped.slice(g.start, g.end), declares: g.names}));
  return {modules, data, shaped};
}

export function expandModules(modules, data) {
  return modules.map(m => m.source).join('').replace(/\/\*@nap:d-([0-9a-f]{12})@\*\/0/g, (_, id) => { const v = data.get(id); if (v === undefined) throw new Error(`missing data ${id}`); return v; });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [splitDir, outDir] = process.argv.slice(2), ti = process.argv.indexOf('--data-threshold');
  const threshold = ti > 0 ? +process.argv[ti + 1] : 2048;
  const rep = JSON.parse(readFileSync(path.join(splitDir, 'split.json'), 'utf8'));
  const main = rep.scripts.filter(s => s.type === 'script').sort((a, b) => b.bytes - a.bytes)[0];
  const code = readFileSync(path.join(splitDir, 'scripts', `script-${main.index}.js`), 'utf8');
  const {modules, data} = modularize(code, {threshold});
  if (expandModules(modules, data) !== code) throw new Error('modularize round-trip mismatch');
  const dataDir = assertLocalPath(path.join(splitDir, 'modules-data'));
  mkdirSync(dataDir, {recursive: true});
  for (const [id, v] of data) writeFileSync(path.join(dataDir, `${id}.txt`), v);
  if (existsSync(outDir)) for (const f of readdirSync(outDir)) if (/^\d{3}-.*\.js$/.test(f)) rmSync(path.join(outDir, f));
  mkdirSync(outDir, {recursive: true});
  for (const m of modules) writeFileSync(path.join(outDir, m.file), m.source);
  const others = rep.scripts.filter(s => s !== main);
  for (const s of others) writeFileSync(path.join(outDir, s.type === 'style' ? `style-${s.index}.css` : `boot-${s.index}.js`), readFileSync(path.join(splitDir, 'scripts', `${s.type}-${s.index}.${s.type === 'script' ? 'js' : 'css'}`), 'utf8'));
  writeFileSync(path.join(outDir, 'index.template.html'), readFileSync(path.join(splitDir, 'skeleton.html'), 'utf8'));
  const manifest = {source_sha256: rep.source_sha256, generated_by: 'tools/migration/modularize.mjs', dataThreshold: threshold,
    blocks: rep.scripts.map(s => s === main ? {index: s.index, type: 'script', modules: modules.map(m => m.file)} : {index: s.index, type: s.type, file: s.type === 'style' ? `style-${s.index}.css` : `boot-${s.index}.js`}),
    splitData: rep.data.map(d => ({id: d.id, kind: d.kind, name: d.name, bytes: d.bytes, sha256: d.sha256})),
    moduleData: [...data].map(([id, v]) => ({id, bytes: Buffer.byteLength(v), sha256: sha(v)})),
    modules: modules.map(m => ({file: m.file, subsystem: m.subsystem, bytes: Buffer.byteLength(m.source), sha256: sha(m.source), declares: m.declares.slice(0, 40)}))};
  writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 1));
  const bySub = {}; for (const m of modules) bySub[m.subsystem] = (bySub[m.subsystem] ?? 0) + Buffer.byteLength(m.source);
  console.log(JSON.stringify({modules: modules.length, moduleData: data.size, moduleDataBytes: [...data.values()].reduce((n, v) => n + v.length, 0), codeBytes: modules.reduce((n, m) => n + m.source.length, 0), subsystems: Object.keys(bySub).length, bySub}, null, 1));
}
