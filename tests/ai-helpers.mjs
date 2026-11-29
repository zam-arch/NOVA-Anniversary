// Utilidades de prueba: fixtures sintéticos (sin datos originales).
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
export function loadEngine() {
  const ctx = vm.createContext({ TextDecoder, Uint8Array, Uint32Array, DataView, Error, Map, Set });
  for (const f of ['nova-ai-formats.js', 'nova-cff-runtime.js'])
    vm.runInContext(readFileSync(new URL('../engine/' + f, import.meta.url), 'utf8'), ctx, { filename: f });
  return { F: ctx.NovaAIFormats, R: ctx.NovaCFFRuntime, ctx };
}
export function prng(seed) { let s = seed >>> 0; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; return (s >>>= 0); }; }
export function utf16(text) { const b = new Uint8Array(2 + text.length * 2); b[0] = 0xff; b[1] = 0xfe; for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); b[2 + 2 * i] = c & 255; b[3 + 2 * i] = c >> 8; } return b; }
// LVL sintético: records = [{type,id,payload:Uint8Array (bytes tras el id)}]
export function buildLVL(strings, records, declared = records.length) {
  const st = [0]; const offs = {};
  for (const s of strings) { offs[s] = st.length; for (const ch of s) st.push(ch.charCodeAt(0)); st.push(0); }
  const recBytes = records.reduce((a, r) => a + 8 + r.payload.length, 0);
  const b = new Uint8Array(32 + st.length + 28 + recBytes + 2), dv = new DataView(b.buffer);
  dv.setUint16(0, 0x5a, true); dv.setUint16(2, declared, true); dv.setUint32(28, st.length, true);
  b.set(st, 32);
  let i = 32 + st.length + 28;
  for (const r of records) { dv.setUint16(i, r.type, true); dv.setUint16(i + 2, 4 + r.payload.length, true); dv.setUint32(i + 4, r.id, true); b.set(r.payload, i + 8); i += 8 + r.payload.length; }
  dv.setUint16(i, 0xffff, true);
  return { bytes: b, offs };
}
// Carga útil con transformación (pos, quat, escala) + marcador + campos u32/i32 desde +52.
export function payload(fields = {}, size = 48, transform = [1, 2, 3, 0, 0, 0, 1, 1, 1, 1]) {
  const p = new Uint8Array(size), dv = new DataView(p.buffer);
  transform.forEach((v, k) => dv.setFloat32(k * 4, v, true)); // +8 en el registro
  dv.setUint32(40, 0xcccccc01, true); // +48
  for (const [o, v] of Object.entries(fields)) dv.setInt32(+o - 8, v, true);
  return p;
}
