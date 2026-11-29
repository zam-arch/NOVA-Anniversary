// Headless QA captures of assembled campaign maps (Playwright Chromium + SwiftShader WebGL 2).
// Reads the LOCAL IPA; writes PNGs and a JSON report to local/captures/ (ignored by git: the
// images contain original textures and must never be committed).
//
//   node tools/maps/capture.mjs [ipa] [--levels location_01_ship/level_01,...] [--size 1280x720] [--out local/captures]
import { createServer } from 'node:http';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { parseLvl } from '../../engine/formats/lvl.js';
import { collectInstances, buildBatches } from '../../engine/formats/level-assembly.js';
import { classifyMaterial } from '../../engine/formats/material.js';
import { decodeBtex, decodeTga } from '../../engine/formats/texture.js';
import { openSource, makeLoaders, CAMPAIGN_LEVELS } from '../map-audit.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const flag = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const positional = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
const IPA = positional[0] ?? process.env.NOVA_IPA ?? join(ROOT, 'local/originals/nova-ipad-1.0.6.ipa');
const OUT = resolve(ROOT, flag('--out', 'local/captures'));
const [W, H] = flag('--size', '1280x720').split('x').map(Number);
const levels = flag('--levels', null)?.split(',') ?? CAMPAIGN_LEVELS;

export function decodeTexture(packs, pack, name) {
  const file = 'textures_bin/' + name.replace(/\\/g, '/').split('/').pop();
  const src = packs.find(file, pack);
  if (!src) return null;
  const b = packs.read(src, file);
  try {
    if (b[0] === 0x42 && b[1] === 0x54) { const d = decodeBtex(b, { alpha: 'data' }); return { width: d.width, height: d.height, rgba: d.rgba }; }
    const t = decodeTga(b); return { width: t.width, height: t.height, rgba: t.rgba, origin: t.origin };
  } catch { return null; }
}

// Packs typed arrays into one binary: [u32 jsonLength][json][aligned buffers...]
function packBinary(meta, buffers) {
  const parts = []; let offset = 0;
  const table = buffers.map((b) => { offset = Math.ceil(offset / 4) * 4; const e = { offset, length: b.byteLength, type: b.constructor.name }; parts.push([offset, b]); offset += b.byteLength; return e; });
  const json = new TextEncoder().encode(JSON.stringify({ ...meta, buffers: table }));
  const head = Math.ceil((4 + json.length) / 4) * 4;
  const out = new Uint8Array(head + offset);
  new DataView(out.buffer).setUint32(0, json.length, true); out.set(json, 4);
  for (const [o, b] of parts) out.set(new Uint8Array(b.buffer, b.byteOffset, b.byteLength), head + o);
  return out;
}

export function prepareLevel(packs, loaders, level) {
  const [pack, name] = level.split('/');
  const lvl = parseLvl(packs.read(pack, name + '.lvl'));
  const { instances, draws } = collectInstances(lvl, loaders.loadModel(pack));
  const classify = (model, i) => classifyMaterial(model, i, (img) => loaders.texture(pack, img));
  const batches = buildBatches(draws, { classify });
  const buffers = [], textures = new Map(), meta = { level, batches: [], textures: [], views: [] };
  const push = (a) => (a ? (buffers.push(a), buffers.length - 1) : -1);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const b of batches) {
    for (let i = 0; i < b.positions.length; i++) { const c = i % 3; if (b.positions[i] < min[c]) min[c] = b.positions[i]; if (b.positions[i] > max[c]) max[c] = b.positions[i]; }
    const info = b.materialInfo;
    for (const t of [info?.diffuse?.image, info?.lightmap?.image]) if (t && !textures.has(t.toLowerCase())) {
      const img = decodeTexture(packs, pack, t);
      textures.set(t.toLowerCase(), img);
      meta.textures.push({ name: t, width: img?.width ?? 0, height: img?.height ?? 0, buffer: push(img?.rgba ?? null) });
    }
    meta.batches.push({ key: b.key, materialInfo: info && { name: info.name, alphaMode: info.alphaMode, diffuse: info.diffuse, lightmap: info.lightmap, diffuseColor: info.diffuseColor },
      positions: push(b.positions), colors: push(b.colors), uv0: push(b.uv0), uv1: push(b.uv1), indices: push(b.indices) });
  }
  meta.bounds = [min, max];
  // Views: top-down plus first-person views from the level's spawn records (type 69) or waypoints.
  const marks = lvl.records.filter((r) => r.trs && (r.type === 69 || r.type === 67));
  const picks = marks.length ? [0, Math.floor(marks.length / 3), Math.floor((2 * marks.length) / 3), marks.length - 1].map((i) => marks[i]) : [];
  meta.views.push({ id: 'top', kind: 'top' });
  [...new Set(picks)].forEach((r, i) => {
    for (const [k, yaw] of [['a', 0], ['b', Math.PI * 2 / 3], ['c', Math.PI * 4 / 3]]) meta.views.push({ id: `p${i}${k}`, kind: 'fps', record: r.id, type: r.type, eye: [r.trs[0], r.trs[1], r.trs[2] + 60], yaw, pitch: -0.1 });
  });
  meta.instances = { total: instances.length, missing: instances.filter((x) => x.status === 'missing-model').map((x) => x.ref) };
  return { meta, binary: packBinary(meta, buffers) };
}

const PAGE = `<!doctype html><html><body style="margin:0;background:#000"><canvas id="c" width="${W}" height="${H}"></canvas>
<script type="module">
import { createMapRenderer, fpsCamera, topCamera } from '/tools/maps/preview-renderer.js';
const gl = document.getElementById('c').getContext('webgl2', { preserveDrawingBuffer: true, antialias: false });
const ctor = { Float32Array, Uint8Array, Uint32Array };
window.loadLevel = async () => {
  const bin = new Uint8Array(await (await fetch('/level.bin')).arrayBuffer());
  const n = new DataView(bin.buffer).getUint32(0, true);
  const meta = JSON.parse(new TextDecoder().decode(bin.subarray(4, 4 + n)));
  const head = Math.ceil((4 + n) / 4) * 4;
  const buf = (i) => { if (i < 0) return null; const e = meta.buffers[i]; const C = ctor[e.type]; return new C(bin.buffer, head + e.offset, e.length / C.BYTES_PER_ELEMENT); };
  const tex = new Map(meta.textures.map((t) => [t.name.toLowerCase(), t.buffer >= 0 ? { width: t.width, height: t.height, rgba: buf(t.buffer) } : null]));
  const r = createMapRenderer(gl);
  r.upload(meta.batches.map((b) => ({ positions: buf(b.positions), colors: buf(b.colors), uv0: buf(b.uv0), uv1: buf(b.uv1), indices: buf(b.indices), materialInfo: b.materialInfo })), (name) => tex.get(name.toLowerCase()) ?? null);
  window.view = (v) => {
    const cam = v.kind === 'top' ? topCamera(meta.bounds[0], meta.bounds[1], ${W / H}) : fpsCamera(v.eye, v.yaw, v.pitch, { aspect: ${W / H} });
    const t0 = performance.now(); r.render(cam); gl.finish(); return performance.now() - t0;
  };
  return { views: meta.views, batches: r.stats.batches, triangles: r.stats.triangles, missingTextures: [...r.stats.missingTextures], error: gl.getError() };
};
window.ready = true;
</script></body></html>`;

const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html' };

async function main() {
  const require = createRequire(import.meta.url);
  const { chromium } = require('playwright');
  const { packs } = openSource(IPA);
  const loaders = makeLoaders(packs);
  let current = null;
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    if (url.pathname === '/level.bin') { res.writeHead(200, { 'content-type': 'application/octet-stream' }); return res.end(current); }
    if (/^\/(engine|tools)\/[\w/.-]+\.m?js$/.test(url.pathname)) {
      try { res.writeHead(200, { 'content-type': MIME[extname(url.pathname)] }); return res.end(readFileSync(join(ROOT, url.pathname))); } catch { /* fallthrough */ }
    }
    res.writeHead(404); res.end();
  }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const report = [];
  try {
    for (const level of levels) {
      const t0 = Date.now();
      const { meta, binary } = prepareLevel(packs, loaders, level);
      current = binary;
      const page = await browser.newPage({ viewport: { width: W, height: H } });
      const logs = [];
      page.on('console', (m) => logs.push(m.text())); page.on('pageerror', (e) => logs.push(String(e)));
      await page.goto(base); await page.waitForFunction('window.ready');
      const info = await page.evaluate(() => window.loadLevel());
      const dir = join(OUT, level.replace('/', '__')); mkdirSync(dir, { recursive: true });
      const views = [];
      for (const v of info.views) {
        const ms = await page.evaluate((x) => window.view(x), v);
        await page.locator('#c').screenshot({ path: join(dir, `${v.id}.png`) });
        views.push({ ...v, frameMs: +ms.toFixed(1) });
      }
      await page.close();
      const row = { level, batches: info.batches, triangles: info.triangles, textures: meta.textures.length, missingTextures: info.missingTextures, missingModels: meta.instances.missing, glError: info.error, logs, views, seconds: (Date.now() - t0) / 1000 };
      report.push(row);
      console.log(`${level}: ${row.batches} lotes, ${row.triangles} triángulos, ${views.length} vistas, ${row.missingTextures.length} texturas ausentes, ${row.seconds}s`);
    }
  } finally { await browser.close(); server.close(); }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 1));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exit(1); });
