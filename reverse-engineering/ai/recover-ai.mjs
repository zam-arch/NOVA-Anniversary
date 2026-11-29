#!/usr/bin/env node
// Recuperación de IA, eventos, disparadores, oleadas y sonidos desde el IPA local.
// Uso: node reverse-engineering/ai/recover-ai.mjs [ipa] [--out dir]
// Escribe SOLO en local/ (ignorado por Git). summary.json no contiene datos
// originales (solo recuentos y hashes) y puede citarse en la documentación.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, join } from 'node:path';
import { Zip } from './zip.mjs';
import { F, R } from './load-engine.mjs';

export const EXPECTED_IPA_SHA256 = '8fa64d2169ba9e4f264c708872ddf30151ed14455be48f7937907a582a956772';
const sha = b => createHash('sha256').update(b).digest('hex');
const lower = s => s.toLowerCase();
const APP = 'Payload/NovaHD.app/';

// Familias de sonido por tipo de enemigo: hipótesis por nombre de archivo.
export const ENEMY_SFX = { fiend: 'sfx_fiend_', grunt: 'sfx_grunt_', imp: 'sfx_imp_', heavyDaemon: 'sfx_heavy_demon_',
  redDaemon: 'sfx_reddemon_', marine: 'sfx_infected_', finalBoss: 'sfx_finalboss_', sentinel: 'sfx_mono_turret_', spiderBoss: 'sfx_boss_' };
// Prefijos de nombre de parámetro en consts por tipo de enemigo (hipótesis por
// nombre; finalBoss = SENTINEL_BOSS por los cristales de mc_level_boss).
export const ENEMY_CONST_PREFIX = { fiend: ['FIEND_'], grunt: ['GRUNT_'], imp: ['IMP_'], heavyDaemon: ['HD_', 'HEAVYDAEMON_'],
  redDaemon: ['RED_'], marine: ['MARINE_', 'CORRUPTED_'], sentinel: ['SENTINEL_'], spiderBoss: ['SPIDERBOSS_'], finalBoss: ['SENTINEL_BOSS_'] };
const EXCLUDE = { sentinel: ['SENTINEL_BOSS_'] };
export function constListsFor(kind, consts) {
  const pre = ENEMY_CONST_PREFIX[kind] || [], ex = EXCLUDE[kind] || [];
  const up = n => n.toUpperCase();
  const hit = p => pre.some(x => up(p.name).startsWith(x)) && !ex.some(x => up(p.name).startsWith(x));
  // Una lista pertenece al tipo si al menos el 30 % de sus parámetros llevan su prefijo
  // (excluye listas mixtas, p. ej. la de proyectiles/armas).
  return Object.keys(consts.lists).map(Number).filter(l => {
    const ps = consts.params.filter(p => p.list === l);
    return ps.filter(hit).length / ps.length >= 0.3;
  }).sort((a, b) => a - b);
}

export function openIPA(path) {
  const buf = readFileSync(path);
  const ipa = new Zip(buf);
  const packs = new Map();
  for (const n of ipa.names()) if (n.startsWith(APP) && n.endsWith('.pack')) packs.set(basename(n, '.pack'), new Zip(ipa.read(n)));
  return { sha256: sha(buf), bytes: buf.length, packs };
}

export function recoverGL(entities) {
  const names = new Set(entities.names());
  const pairs = [];
  for (const n of names) {
    if (!n.endsWith('.xml')) continue;
    const bin = n.slice(0, -4) + '.bin';
    if (!names.has(bin)) continue;
    const plain = entities.read(n), cipher = entities.read(bin);
    if (plain.length === cipher.length) pairs.push({ name: n, plain, cipher });
  }
  pairs.sort((a, b) => a.name.localeCompare(b.name));
  const table = F.deriveGLTable(pairs);
  const check = pairs.map(p => {
    const { data, undecodedTail } = F.glDecrypt(p.cipher, table), n = p.plain.length - undecodedTail;
    return { name: p.name, bytes: p.plain.length, words: n / 4, wordExact: Buffer.compare(Buffer.from(data.subarray(0, n)), p.plain.subarray(0, n)) === 0, undecodedTail };
  });
  const tableSha = sha(Buffer.concat([Buffer.from(table.key.buffer), Buffer.from(table.rot)]));
  return { pairs: pairs.length, samples: table.samples, table, tableSha, check };
}

export function recoverAll(ipaPath) {
  const ipa = openIPA(ipaPath);
  const entities = ipa.packs.get('entities');
  const gl = recoverGL(entities);
  const constsBin = entities.read('consts.bin');
  const constsDec = F.glDecrypt(constsBin, gl.table);
  const consts = F.parseConsts(constsDec.data);

  // CFF de todos los paquetes.
  const cff = new Map(), cffErrors = [], vocab = {};
  let threads = 0, commands = 0;
  for (const [pack, z] of ipa.packs) for (const n of z.names()) {
    if (!lower(n).endsWith('.cff')) continue;
    try {
      const c = F.parseCFF(z.read(n)); cff.set(pack + '/' + n, c); threads += c.threads.length;
      for (const t of c.threads) for (const b of t.times) for (const k of b.commands) {
        commands++;
        const v = (vocab[k.name] ||= { id: k.id, count: 0, ids: [], signatures: {} });
        v.count++; if (!v.ids.includes(k.id)) v.ids.push(k.id);
        const sig = k.attrs.map(a => a.type + ':' + a.name).join(' ');
        v.signatures[sig] = (v.signatures[sig] || 0) + 1;
      }
    } catch (e) { cffErrors.push({ file: pack + '/' + n, error: String(e.message) }); }
  }

  // Inventario de sonidos.
  const sounds = new Map();
  for (const pack of ['sounds', 'streams', 'voices']) for (const n of ipa.packs.get(pack)?.names() || []) if (lower(n).endsWith('.wav')) sounds.set(lower(basename(n)), pack + '/' + n);
  const sfxRefs = {}, voiceRefs = {};
  for (const c of cff.values()) for (const t of c.threads) for (const b of t.times) for (const k of b.commands) for (const a of k.attrs) {
    if (a.name === '$SfxID' && a.value) sfxRefs[a.value] = sounds.get(lower(a.value)) || null;
    if (/^\$MAIN_STRINGID/.test(a.name) && a.value) voiceRefs[a.value] = sounds.get(lower(a.value.replace(/^STR_/, '')) + '.wav') || null;
  }

  // Niveles.
  const levels = [], ambient = {}, enemyCounts = {}, enemyAnims = {};
  for (const [pack, z] of ipa.packs) for (const n of z.names()) {
    if (!lower(n).endsWith('.lvl')) continue;
    const raw = z.read(n), row = { pack, level: n, sha256: sha(raw) };
    try {
      const lvl = F.readLVL(raw);
      const byFile = new Map();
      for (const [k, c] of cff) if (k.startsWith(pack + '/')) byFile.set(lower(basename(k)), c);
      const g = R.buildLevelGraph(lvl, byFile, F);
      const kinds = {};
      for (const r of lvl.records) {
        kinds[r.kind] = (kinds[r.kind] || 0) + 1;
        if (F.ENEMY_TYPES.includes(r.type)) { enemyCounts[r.kind] = (enemyCounts[r.kind] || 0) + 1; if (r.animation) (enemyAnims[r.kind] ||= new Set()).add(r.animation.split('/').pop()); }
        if (r.kind === 'ambientSound' && r.sound) ambient[r.sound] = sounds.get(lower(r.sound.split('/').pop())) || null;
      }
      Object.assign(row, { records: lvl.records.length, kinds, events: g.events.length, eventsBound: g.events.filter(e => e.bound).length,
        cffThreads: g.events.reduce((a, e) => a + e.threads, 0), triggers: g.triggers.length,
        triggersWithEvents: g.triggers.filter(t => t.events.length).length, waveManagers: g.waves.length,
        waveEntries: g.waves.reduce((a, w) => a + w.entries.length, 0),
        waveEnemies: g.waves.reduce((a, w) => a + w.entries.reduce((b, e) => b + e.enemies.length, 0), 0),
        refs: g.events.reduce((a, e) => { for (const r of e.refs) a[r.target ? 'resolved' : r.id === -1 || r.id === 0 ? 'sentinel' : 'missing']++; return a; }, { resolved: 0, sentinel: 0, missing: 0 }),
        linkStats: g.linkStats, graph: g });
    } catch (e) { row.error = String(e.message); }
    levels.push(row);
  }
  levels.sort((a, b) => (a.pack + a.level).localeCompare(b.pack + b.level));

  // Perfiles de IA por tipo de enemigo.
  const profiles = {};
  for (const kind of Object.keys(ENEMY_SFX)) {
    const lists = constListsFor(kind, consts);
    profiles[kind] = { instances: enemyCounts[kind] || 0, constLists: lists,
      params: lists.reduce((a, l) => a + Object.keys(consts.lists[l]).length, 0),
      sounds: [...sounds.keys()].filter(s => s.startsWith(ENEMY_SFX[kind])).sort(),
      animationBanks: [...(enemyAnims[kind] || [])].sort() };
  }
  return { ipa, gl, constsBin, constsDec, consts, cff, cffErrors, vocab, threads, commands, sounds, sfxRefs, voiceRefs, ambient, levels, profiles };
}

export function summarize(r) {
  const cnt = o => { const v = Object.values(o); return { total: v.length, resolved: v.filter(Boolean).length }; };
  return {
    ipa: { sha256: r.ipa.sha256, bytes: r.ipa.bytes, expected: r.ipa.sha256 === EXPECTED_IPA_SHA256, packs: r.ipa.packs.size },
    glCipher: { pairs: r.gl.pairs, wordSamples: r.gl.samples, slots: F.GL_SLOTS, tableSha256: r.gl.tableSha,
      pairsWordExact: r.gl.check.filter(c => c.wordExact).length, pairsWithUndecodedTail: r.gl.check.filter(c => c.undecodedTail).length },
    consts: { binSha256: sha(r.constsBin), bytes: r.constsBin.length, undecodedTail: r.constsDec.undecodedTail,
      plainSha256: sha(Buffer.from(r.constsDec.data)), params: r.consts.params.length, lists: Object.keys(r.consts.lists).length,
      labels: Object.fromEntries(Object.entries(r.consts.labels).map(([k, v]) => [k, { prefix: v.prefix, params: v.params, share: +v.share.toFixed(3) }])) },
    cff: { files: r.cff.size, errors: r.cffErrors.length, threads: r.threads, commands: r.commands, uniqueCommands: Object.keys(r.vocab).length },
    sounds: { wav: r.sounds.size, sfxRefs: cnt(r.sfxRefs), voiceRefs: cnt(r.voiceRefs), ambientRefs: cnt(r.ambient) },
    levels: r.levels.map(l => l.error ? { level: l.pack + '/' + l.level, error: l.error } : {
      level: l.pack + '/' + l.level, records: l.records, events: l.events, eventsBound: l.eventsBound, cffThreads: l.cffThreads,
      triggers: l.triggers, triggersWithEvents: l.triggersWithEvents, waveManagers: l.waveManagers, waveEntries: l.waveEntries,
      waveEnemies: l.waveEnemies, refs: l.refs }),
    enemies: Object.fromEntries(Object.entries(r.profiles).map(([k, p]) => [k, { instances: p.instances, constLists: p.constLists, params: p.params, sounds: p.sounds.length, animationBanks: p.animationBanks.length }])),
  };
}

function mergeLinkStats(levels) {
  const out = {};
  for (const l of levels) for (const [k, s] of Object.entries(l.linkStats || {})) {
    const o = (out[k] ||= { resolved: 0, sentinel: 0, missing: 0, targets: {} });
    o.resolved += s.resolved; o.sentinel += s.sentinel; o.missing += s.missing;
    for (const [t, n] of Object.entries(s.targets)) o.targets[t] = (o.targets[t] || 0) + n;
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2), oi = args.indexOf('--out');
  const out = oi >= 0 ? args[oi + 1] : 'local/extracted/ai';
  const ipaPath = args.find((a, i) => !a.startsWith('--') && i !== oi + 1) || 'local/originals/nova-ipad-1.0.6.ipa';
  const r = recoverAll(ipaPath);
  mkdirSync(out, { recursive: true });
  const summary = summarize(r);
  summary.linkStats = mergeLinkStats(r.levels);
  writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 1));
  // Archivos con contenido original: solo en local/.
  writeFileSync(join(out, 'consts.xml'), Buffer.from(r.constsDec.data));
  writeFileSync(join(out, 'consts.json'), JSON.stringify(r.consts, null, 1));
  writeFileSync(join(out, 'cff-vocabulary.json'), JSON.stringify(r.vocab, null, 1));
  writeFileSync(join(out, 'ai-profiles.json'), JSON.stringify({ profiles: r.profiles, constsByList: r.consts.lists }, null, 1));
  writeFileSync(join(out, 'sounds.json'), JSON.stringify({ sfxRefs: r.sfxRefs, voiceRefs: r.voiceRefs, ambient: r.ambient }, null, 1));
  writeFileSync(join(out, 'levels.json'), JSON.stringify(r.levels.map(({ graph, ...l }) => ({ ...l, graph })), null, 0));
  console.log(JSON.stringify({ ...summary, levels: summary.levels.length, linkStats: Object.keys(summary.linkStats).length }, null, 1));
}
