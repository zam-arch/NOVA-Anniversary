import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildZip, openZip, listZip, crc32, ZipError} from '../tools/lib/zip.mjs';

test('crc32 known vector', () => assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926));
test('stored and deflated entries round-trip, nested zip', () => {
  const inner = buildZip([{name: 'x.bdae', data: 'BRES-synthetic', deflate: true}]);
  const outer = openZip(buildZip([{name: 'a.txt', data: 'hola'}, {name: 'p/inner.pack', data: inner, deflate: true}, {name: 'dir/', data: ''}]));
  assert.deepEqual(outer.entries.map(e => e.name), ['a.txt', 'p/inner.pack', 'dir/']);
  assert.equal(new TextDecoder().decode(outer.read('a.txt')), 'hola');
  assert.equal(new TextDecoder().decode(openZip(outer.read('p/inner.pack')).read('x.bdae')), 'BRES-synthetic');
  assert.ok(outer.entries[2].dir);
});
test('corruption is detected', () => {
  const z = buildZip([{name: 'a.txt', data: 'abcdef'}]);
  const bad = z.slice(); bad[30 + 5] ^= 0xff; // flip a data byte
  assert.throws(() => openZip(bad).read('a.txt'), /crc mismatch/);
  assert.throws(() => listZip(new Uint8Array(10)), ZipError);
  assert.throws(() => openZip(z).read('missing'), /missing entry/);
});
