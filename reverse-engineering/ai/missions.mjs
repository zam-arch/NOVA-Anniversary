// Flujo de misión desde los datos originales: transiciones EndLevel, objetivos,
// puntos de guardado, misiones secundarias, música y enemigos por nivel. Solo
// considera los CFF enlazados desde el LVL de cada nivel de campaña.
import { F } from './load-engine.mjs';

const lower = s => s.toLowerCase();
const norm = s => lower(s).replace(/\.(lvl|irr)$/, '');

// Todas las tablas de cadenas EN del IPA (MAIN + LOCATION_*), clave → texto.
export function allStrings(packs) {
  const out = {};
  for (const [pack, z] of packs) for (const n of z.names()) {
    const m = /^(.*)_map\.bin$/.exec(n);
    if (!m || !z.has(m[1] + '_EN.off')) continue;
    const t = F.parseStringTable(z.read(n), z.read(m[1] + '_EN.off'), z.read(m[1] + '_EN.bin'));
    for (const [k, v] of Object.entries(t)) (out[k] ||= { text: v, file: pack + '/' + m[1] });
  }
  return out;
}

export function missionFlow(r) {
  const strings = allStrings(r.ipa.packs);
  const index = new Map();
  for (const [k, c] of r.cff) index.set(lower(k.split('/')[0] + '/' + k.split('/').pop()), c);
  const order = r.campaign.map(c => norm(c.levelFile));
  return r.campaign.map((c, i) => {
    const lvl = r.levels.find(l => lower(l.level) === lower(c.levelFile));
    const flow = { index: i, level: c.levelFile, endLevel: [], saves: [], objectives: [], messages: 0, sideQuests: [], music: new Set(), enemies: {}, waveActivations: 0 };
    for (const rec of lvl?.graph?.events ?? []) {
      if (!rec.bound) continue;
      const cff = index.get(lower(lvl.pack + '/' + rec.file.split('/').pop()));
      for (const t of cff.threads) for (const b of t.times) for (const k of b.commands) {
        const a = Object.fromEntries(k.attrs.map(x => [x.name, x.value]));
        if (k.name === 'EndLevel') flow.endLevel.push({ event: rec.id, stamp: b.stamp, target: a.$LevelList || null });
        if (k.name === 'Save') flow.saves.push(rec.id);
        if (k.name === 'MarkSideQuest') flow.sideQuests.push({ event: rec.id, quest: a.$SideQuestList });
        if (k.name === 'StartMusic' && a.$SfxID) flow.music.add(a.$SfxID);
        if (k.name === 'ActivateWaveManager') flow.waveActivations++;
        if (/^ShowMessage/.test(k.name)) {
          flow.messages++;
          const o = a.$MAIN_STRINGID_OBJECTIVE;
          if (o) flow.objectives.push({ event: rec.id, key: o, resolved: !!strings[o] });
        }
      }
    }
    for (const [k, n] of Object.entries(lvl?.kinds ?? {})) if (F.ENEMY_TYPES.some(t => F.ENTITY_KINDS[t] === k)) flow.enemies[k] = n;
    flow.music = [...flow.music].sort();
    const targets = [...new Set(flow.endLevel.map(e => e.target && norm(e.target)))];
    // EndLevel con lista vacía: hipótesis = avanzar al siguiente de la tabla del ejecutable.
    flow.endLevelEmptyOnly = targets.length > 0 && targets.every(t => !t);
    const next = order[i + 1] ?? null;
    flow.next = next;
    // jr_Level_01 (sin sufijo) nombra el par part1/part2 en los datos originales.
    flow.endLevelMatchesNext = next !== null && targets.some(t => t && (t === next || next.startsWith(t + '_part')));
    return flow;
  });
}
