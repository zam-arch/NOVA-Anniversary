// Tablas del ejecutable NovaHD (Mach-O ARM 32 bits) útiles para reconstruir la
// organización del juego: orden de misiones y pantallas de carga. Lee punteros
// de __DATA a cadenas C de __TEXT; no desensambla.
export function machoSegments(b) {
  if (b.readUInt32LE(0) !== 0xfeedface) throw Error('Mach-O 32 LE esperado');
  const ncmds = b.readUInt32LE(16), segs = [];
  let o = 28;
  for (let k = 0; k < ncmds; k++) {
    const cmd = b.readUInt32LE(o), size = b.readUInt32LE(o + 4);
    if (cmd === 1) segs.push({ name: b.toString('latin1', o + 8, o + 24).replace(/\0+$/, ''), vmaddr: b.readUInt32LE(o + 24), vmsize: b.readUInt32LE(o + 28), fileoff: b.readUInt32LE(o + 32), filesize: b.readUInt32LE(o + 36) });
    o += size;
  }
  return segs;
}

export function exeReader(b) {
  const segs = machoSegments(b);
  const toOff = va => { for (const s of segs) if (s.filesize && va >= s.vmaddr && va < s.vmaddr + s.filesize) return va - s.vmaddr + s.fileoff; return -1; };
  const cstr = va => {
    const o = toOff(va); if (o < 0) return null;
    const e = b.indexOf(0, o); if (e < 0 || e - o > 128 || e - o < 1) return null;
    for (let i = o; i < e; i++) if (b[i] < 32 || b[i] > 126) return null;
    return b.toString('latin1', o, e);
  };
  return { segs, toOff, cstr };
}

// Busca series de >= minRun punteros consecutivos a cadenas que cumplen `test`.
export function pointerRuns(b, test, minRun = 5) {
  const { segs, cstr } = exeReader(b), runs = [];
  const data = segs.find(s => s.name === '__DATA');
  for (let o = data.fileoff; o + 4 <= data.fileoff + data.filesize; o += 4) {
    const run = [];
    let p = o;
    for (; p + 4 <= data.fileoff + data.filesize; p += 4) { const s = cstr(b.readUInt32LE(p)); if (s === null || !test(s)) break; run.push(s); }
    if (run.length >= minRun) { runs.push({ vmaddr: o - data.fileoff + data.vmaddr, strings: run }); o = p - 4; }
  }
  return runs;
}

// Orden de misiones: la primera serie de .lvl sin repeticiones (índice 0 = tutorial),
// con la serie de .bsprite inmediatamente anterior como pantalla de carga.
export function missionTable(b) {
  const lvl = pointerRuns(b, s => s.endsWith('.lvl'));
  const order = lvl.find(r => new Set(r.strings).size === r.strings.length);
  if (!order) throw Error('tabla de niveles no encontrada');
  const spr = pointerRuns(b, s => s.endsWith('.bsprite')).find(r => r.vmaddr + 4 * r.strings.length === order.vmaddr);
  const doubled = lvl.find(r => r !== order && r.strings.length === 2 * order.strings.length - 1);
  return { vmaddr: order.vmaddr, levels: order.strings, loadingSprites: spr?.strings ?? null, doubledTable: doubled ? { vmaddr: doubled.vmaddr, length: doubled.strings.length } : null };
}
