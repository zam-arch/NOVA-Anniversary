// LVL (level entity file) decoder. Pure JS, no game data.
//
// Layout (verified on all 19 campaign/MP levels of the local 1.0.6 data):
//   0x00  u16 version (90), u16 recordCount, u32 x7 : [type1Count, type7Count, type67Count, 0, 0, 0, stringTableSize]
//   0x20  string table (NUL separated, references are byte offsets into it)
//   +28   u32 x7 : [0, ?, ?, 1, ?, ?, bodySize]   bodySize = bytes from here to EOF minus the 2-byte terminator
//   body  : records { u16 type, u16 length, u32 id, length-4 bytes }  (length counts from the id)
//   A record carries a transform when bytes [+48,+52) == 01 cc cc cc: 10 f32 at +8 (TRS).
import { Reader, FormatError } from './reader.js';

const TRANSFORM_MARK = [0x01, 0xcc, 0xcc, 0xcc];

// Offsets (from the record start) of string references per record type, as observed
// in the data (every value there points at the start of a string). Semantics of the
// types come from the referenced assets; see docs/MAPS-MATERIALS.md for the evidence.
export const RECORD_TYPES = {
  1: { name: 'sector', refs: { mesh: 52 } },
  2: { name: 'sector-variant', refs: { mesh: 52 } },
  4: { name: 'sector-navmesh', refs: { mesh: 52 } },
  6: { name: 'skybox', refs: { mesh: 52 } },
  7: { name: 'door', refs: { mesh: 76, anim: 80 } },
  8: { name: 'static-prop', refs: { mesh: 52 } },
  9: { name: 'animated-prop', refs: { mesh: 52 } },
  29: { name: 'asteroid', refs: { mesh: 52 } },
  32: { name: 'portal', refs: { mesh: 52 } },
  34: { name: 'physics-prop', refs: { mesh: 76 } },
  35: { name: 'pickup', refs: { mesh: 52 } },
  36: { name: 'destructible', refs: { mesh: 76 } },
  37: { name: 'console', refs: { mesh: 76 } },
  38: { name: 'turret', refs: { mesh: 76, anim: 80 } },
  39: { name: 'ceiling-turret', refs: { mesh: 76 } },
  40: { name: 'lift', refs: { mesh: 76 } },
  41: { name: 'target', refs: { mesh: 76 } },
  42: { name: 'train', refs: { mesh: 76 } },
  44: { name: 'cable', refs: { mesh: 52 } },
  45: { name: 'column', refs: { mesh: 76 } },
  46: { name: 'pipe', refs: { mesh: 52 } },
  47: { name: 'additive-plane', refs: { mesh: 52 } },
  48: { name: 'respawn-portal', refs: { mesh: 52 } },
  49: { name: 'energy-beam', refs: { mesh: 52 } },
  51: { name: 'crystal', refs: { mesh: 52 } },
  53: { name: 'respawn-portal-mp', refs: { mesh: 52 } },
  54: { name: 'jump-pad', refs: { mesh: 52 } },
  66: { name: 'event', refs: { cinematic: 52 } },
  67: { name: 'waypoint', refs: {} },
  69: { name: 'spawn', refs: {} },
  71: { name: 'puzzle-container', refs: { mesh: 52 } },
  72: { name: 'ambient-sound', refs: { sound: 52 } },
  80: { name: 'vehicle', refs: { mesh: 76 } },
  132: { name: 'drop-pod', refs: { mesh: 52 } },
  133: { name: 'air-vent', refs: { mesh: 52 } },
  134: { name: 'crystal-portal', refs: { mesh: 76 } },
  135: { name: 'crystal-cluster', refs: { mesh: 76 } },
};

export function parseLvl(bytes) {
  const r = new Reader(bytes);
  const header = r.u32s(0, 8);
  const stringSize = header[7];
  r.check(32, stringSize);
  const strings = r.bytes.subarray(32, 32 + stringSize);
  const sub = 32 + stringSize;
  // Release levels use a 28-byte sub-header; the two prototype files (level_mp, untitled) a
  // 24-byte one. In both, the last u32 is the byte size of the record body.
  let subLength = 0;
  for (const n of [28, 24]) if (sub + n <= r.length && r.u32(sub + n - 4) === r.length - (sub + n)) { subLength = n; break; }
  if (!subLength) throw new FormatError('LVL body size not found after string table', sub);
  const subHeader = r.u32s(sub, subLength / 4);
  const bodyStart = sub + subLength;

  const string = (k) => {
    if (!Number.isInteger(k) || k <= 0 || k >= strings.length || strings[k - 1] !== 0 || strings[k] === 0) return null;
    const e = strings.indexOf(0, k);
    return new TextDecoder().decode(strings.subarray(k, e < 0 ? strings.length : e));
  };

  const records = [];
  let i = bodyStart;
  while (i + 8 <= r.length) {
    const type = r.u16(i), length = r.u16(i + 2);
    if (length < 4 || i + 4 + length > r.length) break;
    const rec = { offset: i, type, id: r.u32(i + 4), length, kind: RECORD_TYPES[type]?.name ?? null };
    if (length >= 48 && TRANSFORM_MARK.every((b, k) => r.bytes[i + 48 + k] === b)) {
      const trs = r.f32s(i + 8, 10);
      if (trs.every(Number.isFinite)) rec.trs = trs;
    }
    const refs = RECORD_TYPES[type]?.refs ?? {};
    for (const [key, off] of Object.entries(refs)) {
      if (off + 4 <= 4 + length) { const s = string(r.u32(i + off)); if (s) rec[key] = s; }
    }
    rec.raw = r.bytes.subarray(i, i + 4 + length);
    records.push(rec);
    i += 4 + length;
  }
  const trailing = r.length - i;
  if (trailing !== 2) throw new FormatError(`LVL trailing ${trailing} bytes`, i);
  const version = header[0] & 0xffff, recordCount = header[0] >>> 16;
  if (recordCount !== records.length) throw new FormatError(`LVL declares ${recordCount} records, found ${records.length}`, 0);
  return { header, version, recordCount, subHeader, stringTableSize: stringSize, records, string };
}

// Normalises a reference such as ".\\meshes_bin\\x.bdae" or "../location_x/meshes_bin/y.bdae"
// to {pack, path} (pack null = same pack). Case is preserved; lookups should be case-insensitive.
export function normaliseRef(ref) {
  let q = ref.replace(/\\/g, '/');
  if (q.startsWith('../../../data/game/')) {
    const a = q.split('/');
    return { pack: a[5], path: a.slice(6).join('/') };
  }
  if (q.startsWith('../')) { const a = q.split('/'); return { pack: a[1], path: a.slice(2).join('/') }; }
  return { pack: null, path: q.replace(/^\.\//, '') };
}
