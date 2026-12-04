import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missionTable, pointerRuns } from '../reverse-engineering/ai/exe-tables.mjs';

// Mach-O 32 bits sintético: __TEXT con cadenas y __DATA con tablas de punteros.
function fakeMacho(spr, lvl) {
  const text = [], at = {}; let o = 0x200;
  const buf = Buffer.alloc(0x2000);
  for (const s of [...spr, ...lvl]) { at[s] = o; buf.write(s + '\0', o, 'latin1'); o += s.length + 1; }
  buf.writeUInt32LE(0xfeedface, 0); buf.writeUInt32LE(2, 16);
  const seg = (p, name, vm, off, size) => { buf.writeUInt32LE(1, p); buf.writeUInt32LE(56, p + 4); buf.write(name, p + 8, 'latin1'); buf.writeUInt32LE(vm, p + 24); buf.writeUInt32LE(size, p + 28); buf.writeUInt32LE(off, p + 32); buf.writeUInt32LE(size, p + 36); };
  seg(28, '__TEXT', 0x1000, 0, 0x1000); seg(84, '__DATA', 0x2000, 0x1000, 0x1000);
  let d = 0x1010;
  for (const s of spr) { buf.writeUInt32LE(at[s] + 0x1000, d); d += 4; }
  const lvlAt = d - 0x1000 + 0x2000;
  for (const s of lvl) { buf.writeUInt32LE(at[s] + 0x1000, d); d += 4; }
  d += 8;
  for (const [i, s] of lvl.entries()) { buf.writeUInt32LE(at[s] + 0x1000, d); d += 4; if (i) { buf.writeUInt32LE(at[s] + 0x1000, d); d += 4; } }
  return { buf, lvlAt };
}

test('Ejecutable: tabla de misiones, pantallas de carga y tabla duplicada', () => {
  const lvl = ['t.lvl', 'a.lvl', 'b.lvl', 'c.lvl', 'd.lvl', 'e.lvl'], spr = lvl.map(s => s.replace('.lvl', '.bsprite'));
  const { buf, lvlAt } = fakeMacho(spr, lvl);
  const m = missionTable(buf);
  assert.equal(m.vmaddr, lvlAt);
  assert.deepEqual(m.levels, lvl);
  assert.deepEqual(m.loadingSprites, spr);
  assert.equal(m.doubledTable.length, 11);
  assert.equal(pointerRuns(buf, s => s.endsWith('.lvl')).length, 2);
});

test('Ejecutable: formato no Mach-O se rechaza', () => {
  assert.throws(() => missionTable(Buffer.alloc(64)), /Mach-O/);
});
