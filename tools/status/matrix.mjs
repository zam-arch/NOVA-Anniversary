#!/usr/bin/env node
// Status matrix: one row per system/resource with extracted/decoded/interpreted/integrated/verified.
// Source of truth: docs/status/matrix.json (each thread edits its own rows). Renders docs/STATUS-MATRIX.md.
//   node tools/status/matrix.mjs [--check]
import {readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {REPO_ROOT} from '../lib/paths.mjs';

const VALUES = ['yes', 'partial', 'no', 'n/a'], ICON = {yes: '✅', partial: '🟡', no: '❌', 'n/a': '—'};
export const LEVELS = ['extracted', 'decoded', 'interpreted', 'integrated', 'verified'];

export function validateMatrix(m) {
  const errs = [], ids = new Set();
  if (m.schema !== 'nova-status-matrix/1') errs.push('schema');
  for (const [i, e] of (m.entries ?? []).entries()) {
    const p = `entries[${i}] ${e.id}`;
    if (!e.id || ids.has(e.id)) errs.push(`${p}: id missing or duplicated`); ids.add(e.id);
    for (const k of ['system', 'resource', 'owner', 'evidence']) if (typeof e[k] !== 'string' || !e[k]) errs.push(`${p}: ${k} required`);
    for (const l of LEVELS) if (!VALUES.includes(e[l])) errs.push(`${p}: ${l} must be ${VALUES.join('|')}`);
    // a level cannot be claimed "yes" for verification without evidence of integration or interpretation
    if (e.verified === 'yes' && e.interpreted === 'no') errs.push(`${p}: verified without interpretation`);
    if (e.integrated === 'yes' && e.interpreted === 'no') errs.push(`${p}: integrated without interpretation`);
  }
  return errs;
}

export function render(m) {
  const L = ['# Matriz de estado de la reconstrucción', '', `Generada desde \`docs/status/matrix.json\` (${m.updated}) con \`node tools/status/matrix.mjs\`. Cada hilo actualiza sus filas; no editar este archivo a mano.`, '',
    'Niveles: **extraído** (bytes fuera del IPA) · **decodificado** (estructura leída sin pérdida) · **interpretado** (semántica comprobada con datos o con el ejecutable) · **integrado** (usado por el motor) · **verificado** (prueba automatizada o contraste con el original).', '',
    '| Sistema | Recurso | Extr. | Decod. | Interp. | Integr. | Verif. | Responsable | Evidencia |', '|---|---|:-:|:-:|:-:|:-:|:-:|---|---|'];
  for (const e of [...m.entries].sort((a, b) => a.system.localeCompare(b.system, 'es'))) L.push(`| ${e.system} | ${e.resource} | ${LEVELS.map(l => ICON[e[l]]).join(' | ')} | ${e.owner} | ${e.evidence.replace(/\|/g, '\\|')} |`);
  const tot = l => m.entries.filter(e => e[l] === 'yes').length, app = l => m.entries.filter(e => e[l] !== 'n/a').length;
  L.push('', '**Resumen (completo/aplicable):** ' + LEVELS.map(l => `${l} ${tot(l)}/${app(l)}`).join(' · '), '', 'Leyenda: ✅ completo · 🟡 parcial · ❌ no · — no aplica');
  return L.join('\n') + '\n';
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const src = path.join(REPO_ROOT, 'docs/status/matrix.json'), out = path.join(REPO_ROOT, 'docs/STATUS-MATRIX.md');
  const m = JSON.parse(readFileSync(src, 'utf8')), errs = validateMatrix(m);
  if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
  const md = render(m);
  if (process.argv.includes('--check')) { if (readFileSync(out, 'utf8') !== md) { console.error('docs/STATUS-MATRIX.md out of date: run node tools/status/matrix.mjs'); process.exit(1); } console.log('matrix ok'); }
  else { writeFileSync(out, md); console.log(`wrote ${out} (${m.entries.length} rows)`); }
}
