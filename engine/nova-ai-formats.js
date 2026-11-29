// N.O.V.A. Anniversary — decodificadores de IA, eventos y entidades de nivel.
// Script clásico (navegador o vm de Node). Define globalThis.NovaAIFormats.
// No contiene datos originales: las claves y tablas se derivan en local a partir
// de los archivos del usuario. Ver docs/AI-EVENTS.md.
(function (root) {
  'use strict';

  // ---------------------------------------------------------------------------
  // Cifrado de los .bin de entities.pack (consts.bin, effects.bin, minijuegos).
  // Hecho verificado con 33 pares xml/bin del IPA 1.0.6:
  //   C[i] = rotl32(P[i] XOR K[i mod 1024], R[i mod 1024])   (palabras u32 LE)
  // Generador (hallazgo del hilo 4 en el ejecutable, confirmado aquí contra la
  // tabla empírica en las 1024 posiciones y en las 18 colas): LCG
  // s = s*1664525 + 1013904223, reiniciado cada 4096 bytes; 6 estados por
  // palabra: e0 bit16 = sentido (1 rotl), (e1>>16) mod bits = giro,
  // (e2..e5 >> 16) & 255 = bytes de clave (el primero es el más significativo).
  // La cola de n=1..3 bytes usa los mismos estados con bits = 8n y n bytes de
  // clave. Una tabla derivada de pares no trae `tail`: la cola queda sin descifrar.
  // ---------------------------------------------------------------------------
  const GL_SLOTS = 1024;
  const rotl = (v, r) => (r ? ((v << r) | (v >>> (32 - r))) >>> 0 : v >>> 0);
  const rotr = (v, r) => (r ? ((v >>> r) | (v << (32 - r))) >>> 0 : v >>> 0);

  function words(bytes) {
    const n = bytes.length >>> 2;
    const dv = new DataView(bytes.buffer, bytes.byteOffset, n * 4);
    const out = new Uint32Array(n);
    for (let i = 0; i < n; i++) out[i] = dv.getUint32(i * 4, true);
    return out;
  }

  function checkTable(table) {
    if (!table || !(table.key instanceof Uint32Array) || !(table.rot instanceof Uint8Array) ||
        table.key.length !== GL_SLOTS || table.rot.length !== GL_SLOTS || table.rot.some(r => r > 31))
      throw Error('invalid GL table');
  }

  function glTransform(bytes, table, encrypt) {
    checkTable(table);
    const src = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const out = new Uint8Array(src.length);
    const w = words(src), dv = new DataView(out.buffer);
    for (let i = 0; i < w.length; i++) {
      const s = i % GL_SLOTS;
      const v = encrypt ? rotl((w[i] ^ table.key[s]) >>> 0, table.rot[s])
                        : (rotr(w[i], table.rot[s]) ^ table.key[s]) >>> 0;
      dv.setUint32(i * 4, v, true);
    }
    let tail = src.length - w.length * 4;
    out.set(src.subarray(w.length * 4), w.length * 4);
    if (tail && table.tail) {
      const s = w.length % GL_SLOTS, n = tail, bits = 8 * n, m = (1 << bits) - 1, t = table.tail;
      let v = 0, k = 0;
      for (let j = 0; j < n; j++) { v |= src[w.length * 4 + j] << (8 * j); k = (k << 8) | t.keyBytes[s * 4 + j]; }
      const r = t.rotRaw[s] % bits, left = t.dir[s] === 1;
      const rot = (x, l) => (r ? (l ? ((x << r) | (x >>> (bits - r))) : ((x >>> r) | (x << (bits - r)))) & m : x);
      const o = encrypt ? rot((v ^ k) & m, left) : (rot(v, !left) ^ k) & m;
      for (let j = 0; j < n; j++) out[w.length * 4 + j] = (o >>> (8 * j)) & 255;
      tail = 0;
    }
    return { data: out, undecodedTail: tail };
  }
  const glDecrypt = (b, t) => glTransform(b, t, false);
  const glEncrypt = (b, t) => glTransform(b, t, true);

  // Tabla completa (con colas) a partir de la semilla del generador.
  function glTableFromSeed(seed) {
    let st = seed >>> 0;
    const next = () => (st = (Math.imul(st, 1664525) + 1013904223) >>> 0);
    const key = new Uint32Array(GL_SLOTS), rot = new Uint8Array(GL_SLOTS);
    const dir = new Uint8Array(GL_SLOTS), rotRaw = new Uint16Array(GL_SLOTS), keyBytes = new Uint8Array(GL_SLOTS * 4);
    for (let i = 0; i < GL_SLOTS; i++) {
      dir[i] = (next() >>> 16) & 1; rotRaw[i] = next() >>> 16; // 16 bits completos: el binario hace (s>>16) % bits
      let k = 0;
      for (let j = 0; j < 4; j++) { keyBytes[i * 4 + j] = (next() >>> 16) & 255; k = (k * 256 + keyBytes[i * 4 + j]) >>> 0; }
      const r = rotRaw[i] % 32;
      key[i] = k; rot[i] = dir[i] ? r : (32 - r) % 32;
    }
    return { key, rot, tail: { dir, rotRaw, keyBytes } };
  }

  // Deriva K y R para cada una de las 1024 posiciones a partir de pares
  // conocidos {plain, cipher} de igual longitud. Lanza si queda alguna posición
  // sin cubrir o ambigua, de modo que una tabla devuelta está totalmente probada.
  function deriveGLTable(pairs) {
    const cand = new Array(GL_SLOTS).fill(null);
    let samples = 0;
    for (const { plain, cipher } of pairs) {
      if (plain.length !== cipher.length) throw Error('pair length mismatch');
      const p = words(plain), c = words(cipher);
      for (let i = 0; i < p.length; i++) {
        const s = i % GL_SLOTS; samples++;
        if (cand[s] === null) {
          cand[s] = [];
          for (let r = 0; r < 32; r++) cand[s].push([r, (rotr(c[i], r) ^ p[i]) >>> 0]);
        } else if (cand[s].length > 1) {
          cand[s] = cand[s].filter(([r, k]) => ((rotr(c[i], r) ^ p[i]) >>> 0) === k);
        } else if (((rotr(c[i], cand[s][0][0]) ^ p[i]) >>> 0) !== cand[s][0][1]) {
          cand[s] = [];
        }
        if (cand[s].length === 0) throw Error('GL table contradiction at slot ' + s);
      }
    }
    const missing = [], ambiguous = [];
    cand.forEach((c, s) => { if (c === null) missing.push(s); else if (c.length > 1) ambiguous.push(s); });
    if (missing.length || ambiguous.length)
      throw Error(`GL table incomplete: ${missing.length} missing, ${ambiguous.length} ambiguous`);
    const key = new Uint32Array(GL_SLOTS), rot = new Uint8Array(GL_SLOTS);
    cand.forEach(([[r, k]], s) => { key[s] = k; rot[s] = r; });
    return { key, rot, samples };
  }

  // ---------------------------------------------------------------------------
  // Texto y XML mínimo (sin dependencias). Suficiente para CFF/consts/efectos.
  // ---------------------------------------------------------------------------
  function decodeText(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
    if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return new TextDecoder('utf-8').decode(b.subarray(3));
    if (b.length > 1 && b[1] === 0 && b[0] !== 0) return new TextDecoder('utf-16le').decode(b);
    return new TextDecoder('utf-8').decode(b);
  }

  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const unescape = s => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1))
                 : (e in ENT ? ENT[e] : m));

  // Devuelve la lista de elementos de nivel superior (los CFF tienen varios).
  // lenient: cierra implícitamente elementos sin cerrar (algunos XML originales,
  // p. ej. configuraciones de armas, tienen etiquetas sin '/'); cuenta las reparaciones.
  function parseXmlFragments(text, opts = {}) {
    const top = [], stack = [];
    let repairs = 0;
    let i = 0;
    const err = m => { throw Error(`XML ${m} at ${i}`); };
    while (i < text.length) {
      const lt = text.indexOf('<', i);
      if (lt < 0) break;
      i = lt;
      if (text.startsWith('<!--', i)) { const e = text.indexOf('-->', i + 4); if (e < 0) err('unterminated comment'); i = e + 3; continue; }
      if (text.startsWith('<?', i)) { const e = text.indexOf('?>', i + 2); if (e < 0) err('unterminated PI'); i = e + 2; continue; }
      if (text.startsWith('<![CDATA[', i) || text.startsWith('<!', i)) err('unsupported markup');
      if (text[i + 1] === '/') {
        const e = text.indexOf('>', i); if (e < 0) err('unterminated close');
        const name = text.slice(i + 2, e).trim();
        if (opts.lenient && stack.some(x => x.tag === name)) while (stack[stack.length - 1].tag !== name) { stack.pop(); repairs++; }
        const open = stack.pop();
        if (!open || open.tag !== name) err('mismatched </' + name + '>');
        i = e + 1; continue;
      }
      const m = /^<([A-Za-z_][\w.\-:]*)/.exec(text.slice(i, i + 256));
      if (!m) err('bad tag');
      const el = { tag: m[1], attrs: {}, children: [] };
      i += m[0].length;
      const attrRe = /\s*([A-Za-z_$^][\w.\-:$^]*)\s*=\s*"([^"]*)"|\s*(\/?)>/y;
      for (;;) {
        attrRe.lastIndex = i;
        const a = attrRe.exec(text);
        if (!a) err('bad attribute');
        i = attrRe.lastIndex;
        if (a[1] !== undefined) { el.attrs[a[1]] = unescape(a[2]); continue; }
        (stack.length ? stack[stack.length - 1].children : top).push(el);
        if (!a[3]) stack.push(el);
        break;
      }
    }
    if (stack.length) err('unclosed <' + stack[stack.length - 1].tag + '>');
    if (opts.lenient) top.repairs = repairs;
    return top;
  }

  // ---------------------------------------------------------------------------
  // consts.xml: <param name value list default/>. "list" agrupa parámetros por
  // tipo de entidad; el mismo nombre puede repetirse en listas distintas.
  // ---------------------------------------------------------------------------
  function parseConsts(textOrBytes) {
    const text = typeof textOrBytes === 'string' ? textOrBytes : decodeText(textOrBytes);
    const params = [];
    for (const el of parseXmlFragments(text)) {
      if (el.tag !== 'param') throw Error('consts: unexpected <' + el.tag + '>');
      const { name, value, list } = el.attrs;
      if (name === undefined || value === undefined || !/^\d+$/.test(list || '')) throw Error('consts: bad param');
      const num = Number(value);
      params.push({ name: name.trim(), rawName: name, value: Number.isFinite(num) && value.trim() !== '' ? num : value,
                    list: +list, default: el.attrs.default === '1' });
    }
    const lists = {};
    for (const p of params) (lists[p.list] ||= {})[p.name] = p.value;
    return { params, lists, labels: labelConstLists(params) };
  }

  // Etiqueta cada lista por el prefijo dominante (hipótesis automática y medible).
  function labelConstLists(params) {
    const by = {};
    for (const p of params) {
      const pre = p.name.split('_')[0].toUpperCase();
      ((by[p.list] ||= {})[pre] = (by[p.list][pre] || 0) + 1);
    }
    const out = {};
    for (const [l, c] of Object.entries(by)) {
      const total = Object.values(c).reduce((a, b) => a + b, 0);
      const [pre, n] = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
      out[l] = { prefix: pre, share: n / total, params: total };
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // XML de atributos tipados (configuración de armas, location_*.xml):
  // <bloque> <int|float|bool|string name value/> <stringwarray name count value0…/> </bloque>
  // ---------------------------------------------------------------------------
  function parseAttributeBlocks(textOrBytes) {
    const text = typeof textOrBytes === 'string' ? textOrBytes : decodeText(textOrBytes);
    const els = parseXmlFragments(text, { lenient: true });
    // Un elemento sin cerrar queda como hijo del anterior: se aplana a su bloque.
    const walk = (el, into) => { for (const c of el.children) { into.push(c); walk(c, into); } };
    const blocks = els.map(el => { const children = []; walk(el, children); return { tag: el.tag, children }; });
    blocks.repairs = els.repairs;
    const out = blocks.map(el => {
      const values = {};
      for (const c of el.children) {
        const { name } = c.attrs;
        if (name === undefined) throw Error('attribute block: missing name in <' + c.tag + '>');
        if (c.tag === 'stringwarray') {
          const n = +c.attrs.count;
          if (!Number.isInteger(n) || n < 0) throw Error('stringwarray count');
          values[name] = Array.from({ length: n }, (_, k) => { const v = c.attrs['value' + k]; if (v === undefined) throw Error('stringwarray value' + k); return v; });
        } else values[name] = typedValue(c.tag, c.attrs.value ?? '');
      }
      return { tag: el.tag, values };
    });
    out.repairs = blocks.repairs;
    return out;
  }

  // Tabla de cadenas: X_map.bin (u16 n; n × [u32 bytes, clave UTF-16LE]) +
  // X_LANG.off (u16 n; n × u16 desplazamiento) + X_LANG.bin (texto UTF-16LE).
  function parseStringTable(mapBytes, offBytes, binBytes) {
    const m = new DataView(mapBytes.buffer, mapBytes.byteOffset, mapBytes.byteLength);
    const n = m.getUint16(0, true), keys = [];
    let i = 2;
    const dec = new TextDecoder('utf-16le');
    for (let k = 0; k < n; k++) {
      const len = m.getUint32(i, true); i += 4;
      if (i + len > mapBytes.length) throw Error('string map bounds');
      keys.push(dec.decode(mapBytes.subarray(i, i + len))); i += len;
    }
    if (i !== mapBytes.length) throw Error('string map trailing bytes');
    const o = new DataView(offBytes.buffer, offBytes.byteOffset, offBytes.byteLength);
    if (offBytes.length !== 2 + 2 * n || o.getUint16(0, true) !== n) throw Error('string offsets size');
    const offs = keys.map((_, k) => o.getUint16(2 + 2 * k, true));
    const out = {};
    keys.forEach((key, k) => {
      const a = offs[k], b = k + 1 < n ? offs[k + 1] : binBytes.length;
      if (a > b || b > binBytes.length || a % 2) throw Error('string offset order');
      out[key] = dec.decode(binBytes.subarray(a, b)).replace(/\0+$/, '').trim();
    });
    return out;
  }

  // ---------------------------------------------------------------------------
  // CFF: hilos de cinemática/evento. Valores tipados según la etiqueta.
  // ---------------------------------------------------------------------------
  const THREAD_KINDS = { 0: 'object', 1: 'basic', 2: 'camera', 3: 'player' };
  function typedValue(tag, v) {
    switch (tag) {
      case 'int': if (!/^-?\d+$/.test(v.trim())) throw Error('CFF int: ' + v); return parseInt(v, 10);
      case 'float': { const n = Number(v); if (!Number.isFinite(n)) throw Error('CFF float: ' + v); return n; }
      case 'bool': if (v !== 'true' && v !== 'false') throw Error('CFF bool: ' + v); return v === 'true';
      case 'string': return v;
      case 'color': if (!/^[0-9a-fA-F]{8}$/.test(v)) throw Error('CFF color: ' + v); return parseInt(v, 16) >>> 0;
      case 'vector3d': case 'quaternion': {
        const a = v.split(',').map(Number), n = tag === 'vector3d' ? 3 : 4;
        if (a.length !== n || !a.every(Number.isFinite)) throw Error('CFF ' + tag + ': ' + v);
        return a;
      }
      default: throw Error('CFF unknown attribute type ' + tag);
    }
  }

  function parseCFF(textOrBytes) {
    const text = typeof textOrBytes === 'string' ? textOrBytes : decodeText(textOrBytes);
    const threads = [];
    for (const t of parseXmlFragments(text)) {
      if (t.tag !== 'cinematicThread') throw Error('CFF: unexpected <' + t.tag + '>');
      const type = +t.attrs.type, object = +t.attrs.object;
      if (!Number.isInteger(type) || !Number.isInteger(object)) throw Error('CFF: bad thread header');
      const times = [];
      let last = -1;
      for (const x of t.children) {
        if (x.tag !== 'time') throw Error('CFF: unexpected <' + x.tag + '>');
        const stamp = +x.attrs.stamp;
        if (!Number.isInteger(stamp) || stamp < 0) throw Error('CFF: bad stamp');
        const commands = x.children.map(c => {
          if (c.tag !== 'command') throw Error('CFF: unexpected <' + c.tag + '>');
          const attrs = [];
          for (const block of c.children) {
            if (block.tag !== 'attributes') throw Error('CFF: unexpected <' + block.tag + '>');
            for (const a of block.children) attrs.push({ type: a.tag, name: a.attrs.name, value: typedValue(a.tag, a.attrs.value ?? '') });
          }
          return { name: c.attrs.name, id: +c.attrs.id, attrs };
        });
        times.push({ stamp, commands, ordered: stamp >= last });
        last = Math.max(last, stamp);
      }
      threads.push({ type, kind: THREAD_KINDS[type] || 'unknown', name: t.attrs.name, object, times });
    }
    return { threads };
  }

  // Nombre de atributo con prefijo ^ID^<Tipo> o ^<Rol>^<Tipo>: referencia a entidad.
  function attrReference(name) {
    const m = /^\^([^^]+)\^([^^]+)(?:\^(.+))?$/.exec(name || '');
    if (m) return { role: m[1], target: m[2], alt: m[3] || null };
    if (/^(ObjectID|IDEnemy|LinkToObjectID|UnLinkFromObjectID|\^ObjectID)$/.test(name || '')) return { role: 'ID', target: 'Object', alt: null };
    return null;
  }

  // ---------------------------------------------------------------------------
  // LVL: entidades de nivel (versión 0x5A). Cabecera: u16 versión, u16 nº de
  // registros, u32 nº de sectores, ..., u32 @28 tamaño de la tabla de cadenas.
  // Registro: u16 tipo, u16 longitud (desde el id), u32 id, carga útil.
  // ---------------------------------------------------------------------------
  const MARKER = 0xcccccc01;
  // Tipos con semántica respaldada por nombres de malla y referencias CFF.
  const ENTITY_KINDS = {
    1: 'sector', 2: 'sectorAlt', 3: 'effect', 4: 'collisionMesh', 6: 'skybox', 7: 'door', 8: 'prop', 9: 'animatedProp',
    16: 'group', 17: 'fiend', 20: 'heavyDaemon', 22: 'marine', 23: 'spiderBoss', 24: 'sentinel', 27: 'redDaemon',
    28: 'imp', 29: 'asteroid', 30: 'grunt', 31: 'finalBoss', 32: 'portal', 33: 'particles', 34: 'physicsProp',
    35: 'pickup', 36: 'crate', 37: 'console', 38: 'machineGunStatic', 39: 'machineGunCeiling', 40: 'lift', 42: 'train',
    48: 'respawnPortal', 53: 'respawnPortalAlt', 54: 'jumpPad', 57: 'aiPoint', 64: 'trigger', 66: 'event',
    67: 'waypoint', 69: 'spawnPoint', 71: 'puzzleContainer', 72: 'ambientSound', 80: 'vehicle', 112: 'roomNode',
    113: 'roomLink', 128: 'waveManager', 129: 'waveEntry', 130: 'aux130', 131: 'aux131', 132: 'dropPod', 134: 'crystalPortal',
  };
  const ENEMY_TYPES = new Set([17, 20, 22, 23, 24, 27, 28, 30, 31]);
  // Campos de enlace (desplazamiento desde el inicio del registro). Cada uno se
  // valida contra el tipo de destino en recover-ai; los nombres son hipótesis
  // con tasa de resolución medida (ver docs/AI-EVENTS.md).
  const LINKS = {
    64: { 64: 'event0', 68: 'event1', 72: 'event2', 76: 'event3', 80: 'owner' },
    66: { 56: 'owner' },
    67: { 52: 'next', 56: 'owner' },
    69: { 52: 'waypoint', 56: 'event' },
    129: { 56: 'manager', 64: 'spawnObject', 68: 'waypoint' },
    57: { 52: 'next' },
    // Enemigos: +68 propietario (entrada de oleada, grupo o sector) en todos;
    // el resto depende de la longitud del registro de cada tipo.
    17: { 68: 'owner', 112: 'waypoint' }, 27: { 68: 'owner', 112: 'waypoint' },
    20: { 68: 'owner' }, 23: { 68: 'owner' }, 24: { 68: 'owner', 112: 'trigger' },
    22: { 68: 'owner', 108: 'waypoint', 120: 'trigger' }, 28: { 68: 'owner', 108: 'waypoint', 120: 'trigger' },
    30: { 68: 'owner', 108: 'waypoint', 128: 'aiPoint' }, 31: { 68: 'owner', 108: 'waypoint', 112: 'waypoint2' },
  };
  const STRINGS = {
    1: { 52: 'mesh' }, 7: { 76: 'mesh', 80: 'animation' }, 40: { 76: 'mesh' }, 66: { 52: 'file' }, 72: { 52: 'sound' },
    32: { 52: 'mesh' }, 71: { 52: 'mesh', 56: 'puzzle' }, enemy: { 52: 'mesh', 56: 'animation' },
    2: { 52: 'mesh' }, 3: { 60: 'effect' }, 4: { 52: 'mesh' }, 6: { 52: 'mesh' }, 8: { 52: 'mesh' }, 9: { 52: 'mesh' },
    29: { 52: 'mesh' }, 33: { 52: 'particle' }, 34: { 76: 'mesh' }, 35: { 52: 'mesh' }, 36: { 76: 'mesh' }, 37: { 76: 'mesh' },
    38: { 76: 'mesh', 80: 'animation' }, 39: { 76: 'mesh' }, 41: { 76: 'mesh' }, 42: { 76: 'mesh' }, 45: { 76: 'mesh' },
    46: { 52: 'mesh' }, 47: { 52: 'mesh' }, 48: { 52: 'mesh' }, 49: { 52: 'mesh' }, 51: { 52: 'mesh' }, 53: { 52: 'mesh' },
    54: { 52: 'mesh' }, 80: { 76: 'mesh' }, 132: { 52: 'mesh' }, 133: { 52: 'mesh' }, 134: { 76: 'mesh' }, 135: { 76: 'mesh' },
  };

  function readLVL(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (b.length < 60) throw Error('LVL too short');
    const version = dv.getUint16(0, true), declared = dv.getUint16(2, true);
    if (version !== 0x5a) throw Error('LVL version ' + version);
    const strSize = dv.getUint32(28, true), strStart = 32, recStart = 32 + strSize + 28;
    if (recStart > b.length) throw Error('LVL string table bounds');
    const header = Array.from({ length: 7 }, (_, k) => dv.getUint32(k * 4, true));
    const block = Array.from({ length: 7 }, (_, k) => dv.getUint32(32 + strSize + k * 4, true));
    const str = off => {
      if (!(off > 0 && off < strSize) || b[strStart + off - 1] !== 0) return null;
      let e = strStart + off; while (e < strStart + strSize && b[e]) e++;
      if (e >= strStart + strSize) return null;
      let s = ''; for (let k = strStart + off; k < e; k++) s += String.fromCharCode(b[k]);
      return s.replace(/\\/g, '/');
    };
    const records = [];
    let i = recStart;
    while (i + 8 <= b.length) {
      const type = dv.getUint16(i, true), len = dv.getUint16(i + 2, true);
      if (type === 0xffff) break;
      if (len < 4 || i + 4 + len > b.length) throw Error('LVL record bounds at ' + i);
      const id = dv.getUint32(i + 4, true), r = { type, kind: ENTITY_KINDS[type] || 'type' + type, id, offset: i, length: len };
      if (len >= 48 && dv.getUint32(i + 48, true) === MARKER) {
        const f = Array.from({ length: 10 }, (_, k) => dv.getFloat32(i + 8 + k * 4, true));
        if (f.every(Number.isFinite)) { r.position = f.slice(0, 3); r.rotation = f.slice(3, 7); r.scale = f.slice(7); }
      }
      const enemy = ENEMY_TYPES.has(type);
      for (const [o, name] of Object.entries((enemy ? STRINGS.enemy : STRINGS[type]) || {}))
        if (+o + 4 <= 4 + len) { const s = str(dv.getUint32(i + +o, true)); if (s !== null) r[name] = s; }
      const links = {};
      for (const [o, name] of Object.entries(LINKS[type] || {}))
        if (+o + 4 <= 4 + len) links[name] = dv.getInt32(i + +o, true);
      if (Object.keys(links).length) r.links = links;
      if (enemy) r.params = Array.from({ length: 9 }, (_, k) => dv.getInt32(i + 72 + k * 4, true)); // +72..+104 sin semántica certificada
      records.push(r);
      i += 4 + len;
    }
    if (dv.getUint16(i, true) !== 0xffff) throw Error('LVL missing terminator');
    if (records.length !== declared) throw Error(`LVL record count ${records.length} != header ${declared}`);
    return { version, header, block, records, stringTableBytes: strSize };
  }

  root.NovaAIFormats = {
    GL_SLOTS, rotl, rotr, glDecrypt, glEncrypt, deriveGLTable, glTableFromSeed, decodeText, parseXmlFragments,
    parseConsts, labelConstLists, parseAttributeBlocks, parseStringTable, parseCFF, attrReference, readLVL, ENTITY_KINDS, ENEMY_TYPES: [...ENEMY_TYPES], LINKS,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
