// N.O.V.A. Anniversary — planificador de hilos CFF (eventos/cinemáticas).
// Script clásico. Define globalThis.NovaCFFRuntime. No toca el motor: el host
// aporta los manejadores de órdenes y los predicados de condición.
//
// Modelo (hipótesis documentada en docs/AI-EVENTS.md, no certificada contra el
// ejecutable): cada hilo tiene reloj propio en ms; un bloque <time stamp> se
// ejecuta cuando el reloj alcanza su marca; las órdenes If*/While* bloquean el
// hilo hasta que el predicado se cumple y, en modo 'pause', congelan su reloj.
(function (root) {
  'use strict';

  const CONDITIONS = new Set([
    'IfObjectInWayPoint', 'IfAllEnemyDead', 'IfEnemyDead', 'IfLessEnemiesAlive', 'IfEnemyWillNotRespawn',
    'IfAllEnemiesWillNotRespawn', 'IfCameraInWayPoint', 'IfTutorialEnded', 'IfPlayerUseCar', 'WhileNotEnemyDead',
  ]);
  const TERMINATORS = new Set(['End']);

  const attrMap = cmd => { const o = {}; for (const a of cmd.attrs) o[a.name] = a.value; return o; };

  class CFFEvent {
    constructor(id, cff, opts = {}) {
      this.id = id;
      this.threads = cff.threads.map((t, index) => ({
        index, type: t.type, kind: t.kind, object: t.object,
        // Ordenación estable por marca: algunos CFF no están ordenados.
        times: t.times.map((x, k) => ({ ...x, k })).sort((a, b) => a.stamp - b.stamp || a.k - b.k),
        clock: 0, block: 0, cmd: 0, done: t.times.length === 0, waiting: null,
      }));
      this.conditionMode = opts.conditionMode || 'pause';
      this.time = 0;
    }
    get finished() { return this.threads.every(t => t.done); }
  }

  class CFFRuntime {
    constructor({ handlers = {}, conditions = {}, conditionMode = 'pause', strict = false, maxCommandsPerStep = 10000 } = {}) {
      this.handlers = handlers; this.conditions = conditions; this.conditionMode = conditionMode;
      this.strict = strict; this.maxCommandsPerStep = maxCommandsPerStep;
      this.active = []; this.trace = []; this.unhandled = new Map();
    }
    start(id, cff, opts = {}) {
      const ev = new CFFEvent(id, cff, { conditionMode: opts.conditionMode || this.conditionMode });
      this.active.push(ev); this.trace.push({ t: 0, event: id, op: 'start' });
      return ev;
    }
    stop(id) { this.active = this.active.filter(e => e.id !== id); }
    isRunning(id) { return this.active.some(e => e.id === id); }

    step(dt) {
      if (!(dt >= 0)) throw Error('dt must be >= 0');
      let budget = this.maxCommandsPerStep;
      for (const ev of [...this.active]) {
        ev.time += dt;
        for (const th of ev.threads) {
          if (th.done) continue;
          th.clock += dt;
          budget = this._run(ev, th, budget);
        }
        if (ev.finished) { this.active = this.active.filter(e => e !== ev); this.trace.push({ t: ev.time, event: ev.id, op: 'finish' }); }
      }
      if (budget <= 0) throw Error('CFF command budget exhausted (possible loop)');
    }

    _run(ev, th, budget) {
      while (!th.done && budget > 0) {
        const blk = th.times[th.block];
        if (!blk) { th.done = true; break; }
        if (th.clock < blk.stamp && th.cmd === 0) break;
        const cmd = blk.commands[th.cmd];
        if (!cmd) { th.block++; th.cmd = 0; continue; }
        budget--;
        const ctx = { event: ev.id, thread: th.index, kind: th.kind, object: th.object, stamp: blk.stamp, time: ev.time, args: attrMap(cmd), runtime: this };
        if (CONDITIONS.has(cmd.name)) {
          const pred = this.conditions[cmd.name];
          let ok;
          if (pred) ok = !!pred(ctx, cmd);
          else { this._unhandled(cmd); ok = !this.strict; }
          if (!ok) { if (ev.conditionMode === 'pause') th.clock = blk.stamp; if (!th.waiting) this.trace.push({ t: ev.time, event: ev.id, thread: th.index, op: 'wait', command: cmd.name }); th.waiting = cmd.name; break; }
          if (th.waiting) this.trace.push({ t: ev.time, event: ev.id, thread: th.index, op: 'resume', command: cmd.name });
          th.waiting = null; th.cmd++; continue;
        }
        const h = this.handlers[cmd.name];
        if (h) h(ctx, cmd); else this._unhandled(cmd);
        this.trace.push({ t: ev.time, event: ev.id, thread: th.index, op: 'exec', command: cmd.name, stamp: blk.stamp });
        th.cmd++;
        if (TERMINATORS.has(cmd.name)) { th.done = true; break; }
      }
      return budget;
    }

    _unhandled(cmd) {
      this.unhandled.set(cmd.name, (this.unhandled.get(cmd.name) || 0) + 1);
      if (this.strict) throw Error('Unhandled CFF command ' + cmd.name);
    }
  }

  // Grafo de nivel: disparadores → eventos (CFF) → entidades referenciadas, y
  // gestores de oleadas → entradas → enemigos. Devuelve también estadísticas de
  // resolución de cada campo de enlace, para medir las hipótesis de LVL.
  function buildLevelGraph(lvl, cffByFile, F) {
    const byId = new Map(lvl.records.map(r => [r.id, r]));
    const stats = {};
    const note = (key, v) => {
      const s = (stats[key] ||= { resolved: 0, sentinel: 0, missing: 0, targets: {} });
      if (v === -1 || v === 0) { s.sentinel++; return null; }
      const r = byId.get(v);
      if (!r) { s.missing++; return null; }
      s.resolved++; s.targets[r.kind] = (s.targets[r.kind] || 0) + 1; return r;
    };
    for (const r of lvl.records) for (const [k, v] of Object.entries(r.links || {})) note(r.kind + '.' + k, v);
    const events = lvl.records.filter(r => r.kind === 'event').map(e => {
      const name = (e.file || '').split('/').pop().toLowerCase();
      const cff = cffByFile.get(name) || null;
      const refs = [];
      if (cff) cff.threads.forEach((t, ti) => {
        if (t.object !== -1) refs.push({ thread: ti, field: 'thread.object', id: t.object, target: note('cff.thread.object', t.object)?.kind || null });
        for (const blk of t.times) for (const c of blk.commands) for (const a of c.attrs) {
          if (a.type !== 'int' || !F.attrReference(a.name)) continue;
          refs.push({ thread: ti, command: c.name, field: a.name, id: a.value, target: note('cff.' + c.name + '.' + a.name, a.value)?.kind || null });
        }
      });
      return { id: e.id, file: e.file || null, bound: !!cff, threads: cff ? cff.threads.length : 0, refs };
    });
    const triggers = lvl.records.filter(r => r.kind === 'trigger').map(t => ({
      id: t.id, events: ['event0', 'event1', 'event2', 'event3'].map(k => t.links[k]).filter(v => byId.get(v)?.kind === 'event'),
      owner: t.links.owner,
    }));
    const waves = lvl.records.filter(r => r.kind === 'waveManager').map(m => {
      const entries = lvl.records.filter(r => r.kind === 'waveEntry' && r.links.manager === m.id);
      return { id: m.id, entries: entries.map(en => ({
        id: en.id, spawnObject: en.links.spawnObject, spawnKind: byId.get(en.links.spawnObject)?.kind || null, waypoint: en.links.waypoint,
        enemies: lvl.records.filter(r => r.links && r.links.owner === en.id && F.ENEMY_TYPES.includes(r.type)).map(r => ({ id: r.id, kind: r.kind })),
      })) };
    });
    return { events, triggers, waves, linkStats: stats };
  }

  root.NovaCFFRuntime = { CFFRuntime, CONDITIONS: [...CONDITIONS], buildLevelGraph };
})(typeof globalThis !== 'undefined' ? globalThis : this);
