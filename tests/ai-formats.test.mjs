import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadEngine, prng, utf16, buildLVL, payload } from './ai-helpers.mjs';
const { F } = loadEngine();

function randomTable(seed) {
  const r = prng(seed), key = new Uint32Array(1024), rot = new Uint8Array(1024);
  for (let i = 0; i < 1024; i++) { key[i] = r(); rot[i] = r() % 32; }
  return { key, rot };
}
const ascii = (r, n) => Uint8Array.from({ length: n }, () => 32 + (r() % 95));

test('GL: vector calculado a mano', () => {
  const key = new Uint32Array(1024).fill(0xffffffff), rot = new Uint8Array(1024).fill(8);
  const plain = Uint8Array.of(0x44, 0x33, 0x22, 0x11); // 0x11223344 LE
  const enc = F.glEncrypt(plain, { key, rot }).data;
  // (0x11223344 ^ 0xffffffff) = 0xeeddccbb; rotl 8 = 0xddccbbee
  assert.deepEqual([...enc], [0xee, 0xbb, 0xcc, 0xdd]);
  assert.deepEqual([...F.glDecrypt(enc, { key, rot }).data], [...plain]);
});

test('GL: ida y vuelta con tabla aleatoria y cola sin descifrar', () => {
  const t = randomTable(7), r = prng(9), plain = ascii(r, 10003);
  const enc = F.glEncrypt(plain, t), dec = F.glDecrypt(enc.data, t);
  assert.equal(dec.undecodedTail, 3);
  assert.deepEqual([...dec.data], [...plain]);
  assert.notDeepEqual([...enc.data.subarray(0, 64)], [...plain.subarray(0, 64)]);
});

test('GL: derivación de la tabla desde pares conocidos', () => {
  const t = randomTable(11), r = prng(5);
  const pairs = Array.from({ length: 6 }, () => { const plain = ascii(r, 4096 + (r() % 4096)); return { plain, cipher: F.glEncrypt(plain, t).data }; });
  const d = F.deriveGLTable(pairs);
  assert.deepEqual([...d.key], [...t.key]);
  assert.deepEqual([...d.rot], [...t.rot]);
});

test('GL: tabla incompleta o contradictoria falla', () => {
  const t = randomTable(3), r = prng(1), plain = ascii(r, 400);
  assert.throws(() => F.deriveGLTable([{ plain, cipher: F.glEncrypt(plain, t).data }]), /incomplete/);
  const p2 = ascii(r, 4096), c2 = F.glEncrypt(p2, t).data.slice(); c2[0] ^= 1;
  const p3 = ascii(r, 4096);
  assert.throws(() => F.deriveGLTable([{ plain: p2, cipher: c2 }, { plain: p3, cipher: F.glEncrypt(p3, t).data }]), /contradiction|incomplete/);
  assert.throws(() => F.glDecrypt(plain, { key: new Uint32Array(3), rot: new Uint8Array(3) }), /invalid GL table/);
});

test('XML: fragmentos, comentarios, entidades y errores', () => {
  const x = F.parseXmlFragments('<?xml version="1.0"?>\n<!-- c --><a k="1 &amp; 2"><b/></a><c x="y"></c>');
  assert.equal(x.length, 2);
  assert.equal(x[0].attrs.k, '1 & 2');
  assert.equal(x[0].children[0].tag, 'b');
  assert.throws(() => F.parseXmlFragments('<a><b></a>'), /mismatched/);
  assert.throws(() => F.parseXmlFragments('<a>'), /unclosed/);
});

test('consts: UTF-16 con BOM, listas y etiquetas', () => {
  const xml = '<?xml version="1.0"?>\r\n<param name="FOO_SPEED" value="12.500000" list="3" default="1" />\r\n' +
    '<param name="FOO_RANGE" value="300.000000" list="3" default="0" />\r\n<param name="BAR_X" value="1.000000" list="4" default="0" />\r\n' +
    '<param name="FOO_SPEED" value="2.000000" list="4" default="0" />';
  const c = F.parseConsts(utf16(xml));
  assert.equal(c.params.length, 4);
  assert.equal(c.lists[3].FOO_SPEED, 12.5);
  assert.equal(c.lists[4].FOO_SPEED, 2);
  assert.equal(c.labels[3].prefix, 'FOO');
  assert.equal(c.params[0].default, true);
  assert.throws(() => F.parseConsts('<other/>'), /unexpected/);
});

const CFF = `<?xml version="1.0"?>
<!--Cinematic file-->
<cinematicThread type="0" name="Object Thread" object="77">
  <time stamp="0"><command name="FollowWayPoint" id="8"><attributes>
    <int name="^ID^WayPoint" value="5" /><float name="Speed" value="300.000000" /><int name="$RunType" value="0" /></attributes></command></time>
  <time stamp="100"><command name="IfObjectInWayPoint" id="10"><attributes>
    <int name="ObjectID" value="77" /><int name="^ID^WayPoint" value="5" /><bool name="FullStop" value="false" /></attributes></command>
    <command name="SetScale" id="3"><attributes><vector3d name="Scale" value="0.5, 0.5, 0.5" /></attributes></command></time>
</cinematicThread>
<cinematicThread type="1" name="Basic Thread" object="-1">
  <time stamp="300"><command name="SetupFog" id="15"><attributes><color name="FogColor" value="00313126" /></attributes></command>
  <command name="End" id="9"><attributes></attributes></command></time>
</cinematicThread>`;

test('CFF: hilos, marcas y valores tipados', () => {
  const c = F.parseCFF(utf16(CFF));
  assert.equal(c.threads.length, 2);
  assert.equal(c.threads[0].kind, 'object');
  assert.equal(c.threads[0].object, 77);
  assert.deepEqual([...c.threads[0].times.map(t => t.stamp)], [0, 100]);
  const fw = c.threads[0].times[0].commands[0];
  assert.deepEqual([...fw.attrs.map(a => a.value)], [5, 300, 0]);
  assert.deepEqual([...c.threads[0].times[1].commands[1].attrs[0].value], [0.5, 0.5, 0.5]);
  assert.equal(c.threads[1].times[0].commands[0].attrs[0].value, 0x00313126);
  assert.equal(c.threads[0].times[1].commands[0].attrs[2].value, false);
  assert.throws(() => F.parseCFF(CFF.replace('value="5"', 'value="5x"')), /CFF int/);
});

test('CFF: referencias de atributos', () => {
  assert.deepEqual({ ...F.attrReference('^ID^WayPoint^CameraWayPoint') }, { role: 'ID', target: 'WayPoint', alt: 'CameraWayPoint' });
  assert.equal(F.attrReference('^Position^WayPoint').role, 'Position');
  assert.equal(F.attrReference('IDEnemy').target, 'Object');
  assert.equal(F.attrReference('Speed'), null);
});

test('LVL: registros, transformaciones, cadenas y enlaces', () => {
  const { bytes, offs } = buildLVL(['./cinematics/ev_1.cff', 'mesh.bdae'], [
    { type: 64, id: 10, payload: payload({ 64: 11, 68: -1, 72: -1, 76: -1, 80: 1 }, 80) },
    { type: 66, id: 11, payload: payload({}, 52) },
    { type: 67, id: 12, payload: payload({ 52: 13, 56: 1 }, 56) },
    { type: 67, id: 13, payload: payload({ 52: -1, 56: 1 }, 56) },
    { type: 1, id: 1, payload: payload({}, 48) },
  ]);
  // cadenas: el evento apunta al CFF y el sector a la malla
  const dv = new DataView(bytes.buffer);
  const rec = (n) => { let i = 32 + dv.getUint32(28, true) + 28; for (let k = 0; k < n; k++) i += 4 + dv.getUint16(i + 2, true); return i; };
  dv.setUint32(rec(1) + 52, offs['./cinematics/ev_1.cff'], true);
  dv.setUint32(rec(4) + 52, offs['mesh.bdae'], true);
  const l = F.readLVL(bytes);
  assert.equal(l.records.length, 5);
  const [t, e, w] = l.records;
  assert.equal(t.kind, 'trigger'); assert.equal(t.links.event0, 11); assert.equal(t.links.owner, 1);
  assert.equal(e.file, './cinematics/ev_1.cff');
  assert.equal(w.links.next, 13);
  assert.deepEqual([...t.position], [1, 2, 3]);
  assert.equal(l.records[4].mesh, 'mesh.bdae');
  assert.throws(() => F.readLVL(buildLVL([], [{ type: 1, id: 1, payload: payload() }], 2).bytes), /record count/);
  const bad = bytes.slice(); bad[0] = 0x59;
  assert.throws(() => F.readLVL(bad), /version/);
});

test('GL: tabla por semilla cifra y descifra colas de 1–3 bytes', () => {
  const t = F.glTableFromSeed(12345), r = prng(4);
  for (const n of [4097, 4098, 4099, 5, 6, 7, 8]) {
    const plain = ascii(r, n), enc = F.glEncrypt(plain, t);
    assert.equal(enc.undecodedTail, 0);
    const dec = F.glDecrypt(enc.data, t);
    assert.equal(dec.undecodedTail, 0);
    assert.deepEqual([...dec.data], [...plain]);
  }
  // La derivación desde pares reproduce K y R de la tabla generada.
  const pairs = Array.from({ length: 4 }, () => { const plain = ascii(r, 8192); return { plain, cipher: F.glEncrypt(plain, t).data }; });
  const d = F.deriveGLTable(pairs);
  assert.deepEqual([...d.key], [...t.key]); assert.deepEqual([...d.rot], [...t.rot]);
});

test('Atributos tipados: etiquetas sin cerrar se reparan y stringwarray', () => {
  const x = '<location>\n<stringwarray name="packName" count="2" value0="a.pack" value1="b.pack"/>\n<string name="n" value="X"/>\n</location>\n' +
    '<attributes>\n<int name="ID" value="-1"/>\n<string name="sfx_reload" value="r.wav">\n<float name="RANGE" value="2500.000000"/>\n</attributes>';
  const b = F.parseAttributeBlocks(x);
  assert.equal(b.length, 2);
  assert.deepEqual([...b[0].values.packName], ['a.pack', 'b.pack']);
  assert.equal(b[1].values.ID, -1);
  assert.equal(b[1].values.sfx_reload, 'r.wav');
  assert.equal(b[1].values.RANGE, 2500);
  assert.equal(b.repairs, 1);
  assert.throws(() => F.parseXmlFragments('<a><b></a>'), /mismatched/); // estricto por defecto
});

test('Tabla de cadenas: mapa UTF-16, desplazamientos y texto', () => {
  const u16 = s => Uint8Array.from([...s].flatMap(c => [c.charCodeAt(0), 0]));
  const keys = ['K1', 'KEY2'], texts = ['Hola', 'Mundo'];
  const map = [2, 0]; for (const k of keys) { const b = u16(k); map.push(b.length, 0, 0, 0, ...b); }
  const bin = [], offs = [2, 0];
  for (const t of texts) { offs.push(bin.length & 255, bin.length >> 8); bin.push(...u16(t), 0, 0); }
  const t = F.parseStringTable(Uint8Array.from(map), Uint8Array.from(offs), Uint8Array.from(bin));
  assert.equal(t.K1, 'Hola'); assert.equal(t.KEY2, 'Mundo');
  assert.throws(() => F.parseStringTable(Uint8Array.from(map), Uint8Array.from([3, 0, 0, 0]), Uint8Array.from(bin)), /offsets/);
});
