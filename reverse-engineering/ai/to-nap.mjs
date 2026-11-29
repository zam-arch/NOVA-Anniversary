// Adaptador al contrato NAP v1 del hilo 5 (engine/nap/contract.mjs): kinds `event` y `ai`.
// Puro (sin E/S): recibe el resultado de recoverAll y devuelve assets. La escritura con
// PackWriter la hace tools/pipeline/stages/ai-events.mjs (solo en local/).
const SFX_EVENT = /_(attack|detect|die|dies|grunt|hit|hurt|presence|aggro|claw_hit|summon|fire|intro|throw)(?:_\d+)?\.wav$/;

export function eventAssets(r) {
  const out = [], index = new Map();
  for (const [k, c] of r.cff) index.set((k.split('/')[0] + '/' + k.split('/').pop()).toLowerCase(), c);
  for (const l of r.levels) {
    if (l.error) continue;
    const byEvent = new Map();
    for (const t of l.graph.triggers) for (const e of t.events) (byEvent.get(e) || byEvent.set(e, []).get(e)).push(t.id);
    for (const ev of l.graph.events) {
      const cff = ev.bound ? index.get((l.pack + '/' + ev.file.split('/').pop()).toLowerCase()) : null;
      const actions = [];
      cff?.threads.forEach((t, ti) => t.times.forEach(b => b.commands.forEach(c => actions.push({
        op: c.name, opId: c.id, thread: ti, threadKind: t.kind, object: t.object, stamp: b.stamp,
        args: Object.fromEntries(c.attrs.map(a => [a.name, a.value])) }))));
      const triggers = byEvent.get(ev.id) || [];
      out.push({ id: `event:${l.pack}/${l.level}#${ev.id}`, kind: 'event', status: cff ? 'hypothesis' : 'pending',
        evidence: cff ? 'Estructura CFF verificada (967/967 sin errores); semántica de reloj/condiciones y de las 4 ranuras del trigger por confirmar con el ejecutable.' : 'Evento LVL sin CFF localizado.',
        level: `${l.pack}/${l.level}`, entity: ev.id, file: ev.file,
        trigger: { type: triggers.length ? 'lvl-trigger' : 'script', triggers },
        threads: cff ? cff.threads.map(t => ({ kind: t.kind, object: t.object })) : [],
        actions, refs: ev.refs });
    }
  }
  return out;
}

export function aiAssets(r) {
  return Object.entries(r.profiles).map(([kind, p]) => {
    const sfx = {};
    for (const s of p.sounds) { const m = SFX_EVENT.exec(s); (sfx[m ? m[1] : 'other'] ||= []).push(s); }
    return { id: `ai:${kind}`, kind: 'ai', archetype: kind, status: 'hypothesis',
      evidence: 'Parámetros: consts.bin descifrado (verificado, 354 params). Asignación lista↔enemigo y sonidos↔evento por prefijo de nombre (hipótesis).',
      instances: p.instances, animationBanks: p.animationBanks, constLists: p.constLists,
      params: Object.fromEntries(p.constLists.map(l => [l, r.consts.lists[l]])),
      // Estados = clips originales del banco de animación (nombres verificados en BDAE).
      states: p.clips.map(name => ({ name, source: 'bdae-clip' })),
      actions: p.actions,
      sfx: Object.fromEntries(Object.entries(sfx).filter(([k]) => k !== 'other')) };
  });
}
