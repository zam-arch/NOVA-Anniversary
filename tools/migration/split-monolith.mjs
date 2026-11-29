#!/usr/bin/env node
// Lossless splitter for the local monolithic build (e.g. Nova-Arena-v0.112.html, ~130 MB).
// Separates <script>/<style> code from embedded data (large literals, data: URIs) so the engine can
// be migrated module by module (STATUS.md priority 5) while the data stays in local/.
//   split:    node tools/migration/split-monolith.mjs split   <in.html> <local/monolith/v0.112>
//   rebuild:  node tools/migration/split-monolith.mjs rebuild <local/monolith/v0.112> <out.html>
//   coverage: node tools/migration/split-monolith.mjs coverage <local/monolith/v0.112> [engine dir]
// `split` always rebuilds in memory and aborts unless the SHA-256 matches byte for byte.
import {readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync, rmSync} from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {assertLocalPath} from '../lib/paths.mjs';

const sha = s => createHash('sha256').update(s).digest('hex');
const MARK = (k, i) => `@nap:${k}-${i}@`;

/** Index just past a JS string/template literal starting at s[i] (quote char). */
function skipString(s, i) {
  const q = s[i]; let j = i + 1;
  while (j < s.length) {
    const c = s[j];
    if (c === '\\') { j += 2; continue; }
    if (c === q) return j + 1;
    if (q === '`' && c === '$' && s[j + 1] === '{') { j = skipBalanced(s, j + 1); continue; }
    if (q !== '`' && c === '\n') throw new Error(`unterminated string at ${i}`);
    j++;
  }
  throw new Error(`unterminated string at ${i}`);
}

/** Index just past a balanced {...}/[...]/(...) starting at s[i], string-aware (no regex literals). */
function skipBalanced(s, i) {
  const open = s[i], close = {'{': '}', '[': ']', '(': ')'}[open]; let depth = 0, j = i;
  while (j < s.length) {
    const c = s[j];
    if (c === '"' || c === "'" || c === '`') { j = skipString(s, j); continue; }
    if (c === '/' && s[j + 1] === '/') { j = s.indexOf('\n', j); if (j < 0) return s.length; continue; }
    if (c === '/' && s[j + 1] === '*') { j = s.indexOf('*/', j + 2) + 2; continue; }
    if (c === open) depth++;
    else if (c === close && --depth === 0) return j + 1;
    j++;
  }
  throw new Error(`unbalanced ${open} at ${i}`);
}

/** Find ranges of large embedded data inside one script. */
export function findDataRanges(code, {threshold = 65536} = {}) {
  const ranges = [];
  const decl = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?=[{\["'`])/g;
  let m;
  while ((m = decl.exec(code))) {
    const start = m.index + m[0].length;
    let end;
    try { end = /[{\[]/.test(code[start]) ? skipBalanced(code, start) : skipString(code, start); } catch { continue; }
    if (end - start >= threshold) { ranges.push({kind: 'literal', name: m[1], start, end}); decl.lastIndex = end; }
  }
  const uri = /data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g;
  while ((m = uri.exec(code))) {
    const start = m.index, end = start + m[0].length;
    if (end - start >= Math.min(threshold, 4096) && !ranges.some(r => start >= r.start && start < r.end)) ranges.push({kind: 'data-uri', name: m[0].slice(5, m[0].indexOf(';')).replace('/', '-'), start, end});
  }
  return ranges.sort((a, b) => a.start - b.start);
}

/** Top-level-ish function declarations with their source text (heuristic, string-aware). */
export function listFunctions(code) {
  const out = [], re = /\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/g; let m;
  while ((m = re.exec(code))) {
    try {
      const p = skipBalanced(code, m.index + m[0].length - 1);
      const b = code.indexOf('{', p); if (b < 0) continue;
      const end = skipBalanced(code, b);
      out.push({name: m[1], start: m.index, end, sha256: sha(code.slice(m.index, end))});
      re.lastIndex = end;
    } catch { /* heuristic: skip unparsable */ }
  }
  return out;
}

export function splitHtml(html, opts = {}) {
  for (const k of ['script', 'style', 'literal', 'data-uri']) if (html.includes(`@nap:${k}-`)) throw new Error('input already contains split markers');
  const blocks = [], skeleton = [], data = [], scripts = [];
  // data: URIs in the HTML body/attributes (outside <script>/<style>) are extracted too
  const outside = text => {
    let out = '', p = 0;
    for (const r of findDataRanges(text, {...opts, threshold: 64}).filter(r => r.kind === 'data-uri')) {
      const id = data.length, val = text.slice(r.start, r.end);
      data.push({id, block: -1, kind: 'data-uri', name: r.name, bytes: Buffer.byteLength(val), sha256: sha(val), value: val});
      out += text.slice(p, r.start) + MARK('data-uri', id); p = r.end;
    }
    return out + text.slice(p);
  };
  const re = /(<script\b[^>]*>)([\s\S]*?)(<\/script>)|(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi;
  let last = 0, m;
  while ((m = re.exec(html))) {
    const isScript = !!m[1], open = m[1] ?? m[4], body = m[2] ?? m[5], close = m[3] ?? m[6];
    if (isScript && /\bsrc\s*=/.test(open)) continue;
    skeleton.push(outside(html.slice(last, m.index)), open, MARK(isScript ? 'script' : 'style', blocks.length), close);
    blocks.push({type: isScript ? 'script' : 'style', open, body});
    last = m.index + m[0].length;
  }
  skeleton.push(outside(html.slice(last)));
  for (const [bi, b] of blocks.entries()) {
    let code = b.body, ranges = b.type === 'script' ? findDataRanges(code, opts) : findDataRanges(code, {...opts, threshold: 4096}).filter(r => r.kind === 'data-uri');
    let outCode = '', p = 0;
    for (const r of ranges) {
      const id = data.length, val = code.slice(r.start, r.end);
      data.push({id, block: bi, kind: r.kind, name: r.name, bytes: Buffer.byteLength(val), sha256: sha(val), value: val});
      outCode += code.slice(p, r.start) + (r.kind === 'literal' ? `/*${MARK('literal', id)}*/0` : MARK('data-uri', id));
      p = r.end;
    }
    outCode += code.slice(p);
    let syntax = null;
    if (b.type === 'script' && !/type\s*=\s*["']?(module|text\/plain|application\/json)/i.test(b.open)) {
      try { new vm.Script(outCode, {filename: `script-${bi}.js`}); syntax = 'ok'; } catch (e) { syntax = String(e.message); }
    }
    scripts.push({index: bi, type: b.type, open: b.open, bytes: Buffer.byteLength(b.body), code: outCode, syntax, functions: b.type === 'script' ? listFunctions(outCode).map(({name, sha256}) => ({name, sha256})) : []});
  }
  return {skeleton: skeleton.join(''), scripts, data};
}

export function rebuildHtml({skeleton, scripts, data}) {
  const byId = new Map(data.map(d => [d.id, d.value]));
  const fill = code => code.replace(/\/\*@nap:literal-(\d+)@\*\/0|@nap:data-uri-(\d+)@/g, (_, a, b) => byId.get(+(a ?? b)));
  return fill(skeleton.replace(/@nap:(script|style)-(\d+)@/g, (_, t, i) => scripts[+i].code));
}

function writeSplit(res, dir, srcSha) {
  assertLocalPath(dir);
  for (const sub of ['scripts', 'data']) { const d = path.join(dir, sub); if (existsSync(d)) for (const f of readdirSync(d)) if (/^(data-\d+|script-\d+|style-\d+)\./.test(f)) rmSync(path.join(d, f)); }
  mkdirSync(path.join(dir, 'scripts'), {recursive: true}); mkdirSync(path.join(dir, 'data'), {recursive: true});
  writeFileSync(path.join(dir, 'skeleton.html'), res.skeleton);
  for (const s of res.scripts) writeFileSync(path.join(dir, 'scripts', `${s.type}-${s.index}.${s.type === 'script' ? 'js' : 'css'}`), s.code);
  for (const d of res.data) writeFileSync(path.join(dir, 'data', `data-${d.id}.${d.kind === 'literal' && /^[{\[]/.test(d.value) ? 'json' : 'txt'}`), d.value);
  const report = {source_sha256: srcSha, scripts: res.scripts.map(({code, ...s}) => s), data: res.data.map(({value, ...d}) => d)};
  writeFileSync(path.join(dir, 'split.json'), JSON.stringify(report, null, 1));
  return report;
}

function readSplit(dir) {
  const rep = JSON.parse(readFileSync(path.join(dir, 'split.json'), 'utf8'));
  const scripts = rep.scripts.map(s => ({...s, code: readFileSync(path.join(dir, 'scripts', `${s.type}-${s.index}.${s.type === 'script' ? 'js' : 'css'}`), 'utf8')}));
  const files = readdirSync(path.join(dir, 'data'));
  const data = rep.data.map(d => ({...d, value: readFileSync(path.join(dir, 'data', files.find(f => f.startsWith(`data-${d.id}.`))), 'utf8')}));
  return {rep, parts: {skeleton: readFileSync(path.join(dir, 'skeleton.html'), 'utf8'), scripts, data}};
}

/** Which monolith functions already exist, byte-identical, in the public engine/ dir. */
export function coverage(scripts, engineDir) {
  const repo = new Map();
  for (const f of readdirSync(engineDir).filter(f => f.endsWith('.js'))) for (const fn of listFunctions(readFileSync(path.join(engineDir, f), 'utf8'))) repo.set(fn.name, {file: f, sha256: fn.sha256});
  const all = scripts.flatMap(s => s.functions.map(f => ({...f, script: s.index})));
  const rows = all.map(f => ({...f, repo: repo.get(f.name)?.file ?? null, identical: repo.get(f.name)?.sha256 === f.sha256}));
  return {monolithFunctions: rows.length, inRepo: rows.filter(r => r.repo).length, identical: rows.filter(r => r.identical).length, differing: rows.filter(r => r.repo && !r.identical).map(r => r.name), rows};
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, a, b] = process.argv.slice(2);
  if (cmd === 'split') {
    const html = readFileSync(a, 'utf8'), res = splitHtml(html);
    if (sha(rebuildHtml(res)) !== sha(html)) throw new Error('round-trip mismatch: refusing to write');
    const rep = writeSplit(res, b, sha(html));
    console.log(JSON.stringify({source_sha256: rep.source_sha256, scripts: rep.scripts.length, syntaxErrors: rep.scripts.filter(s => s.syntax && s.syntax !== 'ok').length, functions: rep.scripts.reduce((n, s) => n + s.functions.length, 0), dataBlocks: rep.data.length, dataBytes: rep.data.reduce((n, d) => n + d.bytes, 0), roundTrip: 'identical'}, null, 1));
  } else if (cmd === 'rebuild') {
    const {rep, parts} = readSplit(a), out = rebuildHtml(parts);
    if (sha(out) !== rep.source_sha256) throw new Error('rebuild sha mismatch');
    writeFileSync(assertLocalPath(b), out); console.log('rebuilt', sha(out));
  } else if (cmd === 'coverage') {
    const {parts} = readSplit(a), c = coverage(parts.scripts, b ?? new URL('../../engine', import.meta.url).pathname);
    console.log(JSON.stringify({...c, rows: undefined}, null, 1));
  } else { console.error('usage: split <in.html> <dir> | rebuild <dir> <out.html> | coverage <dir> [engineDir]'); process.exit(2); }
}
