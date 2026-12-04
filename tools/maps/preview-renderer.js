// Minimal WebGL 2 preview renderer for map QA captures (the game renderer lives in engine/render/, thread render-core).
// Source units, Z up. Pass order: opaque -> alpha blend (sorted back to front) -> additive.
// Pure browser module; contains no game data.
import { MAP_FRAGMENT_GLSL } from '../../engine/formats/material.js';

const VERTEX = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec4 aColor; layout(location=2) in vec2 aUv0; layout(location=3) in vec2 aUv1;
uniform mat4 uViewProj; uniform bool uHasColor;
out vec2 vUv0; out vec2 vUv1; out vec4 vColor;
void main(){ vUv0 = aUv0; vUv1 = aUv1; vColor = uHasColor ? aColor : vec4(1.0); gl_Position = uViewProj * vec4(aPos, 1.0); }`;

export const DEFAULT_OPTIONS = {
  lightmapScale: 1.0,   // hypothesis: 1x (2x is the other candidate; see docs/MAPS-MATERIALS.md)
  alphaCutoff: 0.5,
  vertexColor: true,
  flipV: false,         // texture rows are uploaded top-first; UV v used as-is
  cullBackFaces: true,
};

export function createMapRenderer(gl, options = {}) {
  const opt = { ...DEFAULT_OPTIONS, ...options };
  const prog = link(gl, VERTEX, MAP_FRAGMENT_GLSL);
  const u = (n) => gl.getUniformLocation(prog, n);
  const loc = { viewProj: u('uViewProj'), hasColor: u('uHasColor'), albedo: u('uAlbedo'), lightmap: u('uLightmap'), hasLightmap: u('uHasLightmap'), lmScale: u('uLightmapScale'), mode: u('uAlphaMode'), cutoff: u('uAlphaCutoff') };
  const textures = new Map();
  const white = makeTexture(gl, { width: 1, height: 1, rgba: new Uint8Array([255, 255, 255, 255]) });
  const draws = [];
  const stats = { batches: 0, triangles: 0, missingTextures: new Set() };

  function texture(name, lookup) {
    if (!name) return white;
    const key = name.toLowerCase();
    if (!textures.has(key)) {
      const img = lookup(name);
      if (!img) stats.missingTextures.add(name);
      textures.set(key, img ? makeTexture(gl, img, opt.flipV) : white);
    }
    return textures.get(key);
  }

  function colorTexture(rgba) {
    if (!rgba) return white;
    const key = '#' + rgba.join(',');
    if (!textures.has(key)) textures.set(key, makeTexture(gl, { width: 1, height: 1, rgba: Uint8Array.from(rgba) }));
    return textures.get(key);
  }

  // batches: [{positions, colors, uv0, uv1, indices, materialInfo}], lookup(name) -> {width,height,rgba} | null
  function upload(batches, lookup) {
    for (const b of batches) {
      const info = b.materialInfo;
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      attrib(gl, 0, b.positions, 3, gl.FLOAT, false);
      if (b.colors) attrib(gl, 1, b.colors, 4, gl.UNSIGNED_BYTE, true); else gl.vertexAttrib4f(1, 1, 1, 1, 1);
      if (b.uv0) attrib(gl, 2, b.uv0, 2, gl.FLOAT, false); else gl.vertexAttrib2f(2, 0, 0);
      if (b.uv1) attrib(gl, 3, b.uv1, 2, gl.FLOAT, false); else gl.vertexAttrib2f(3, 0, 0);
      const ib = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, b.indices, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      const mode = info?.alphaMode ?? 'opaque';
      const centre = [0, 0, 0];
      const n = b.positions.length / 3;
      for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) centre[k] += b.positions[3 * i + k] / n;
      draws.push({
        vao, count: b.indices.length, mode, centre, hasColor: !!b.colors && opt.vertexColor,
        albedo: info?.diffuse ? texture(info.diffuse.image, lookup) : colorTexture(info?.diffuseColor), lightmap: info?.lightmap ? texture(info.lightmap.image, lookup) : null,
      });
      stats.batches++; stats.triangles += b.indices.length / 3;
    }
  }

  // camera: {viewProj: Float32Array(16) column-major, eye:[x,y,z]}
  function render(camera, { clear = [0.02, 0.03, 0.05, 1] } = {}) {
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(...clear);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(prog);
    gl.uniformMatrix4fv(loc.viewProj, false, camera.viewProj);
    gl.uniform1i(loc.albedo, 0); gl.uniform1i(loc.lightmap, 1);
    gl.uniform1f(loc.lmScale, opt.lightmapScale); gl.uniform1f(loc.cutoff, opt.alphaCutoff);
    const dist = (d) => Math.hypot(d.centre[0] - camera.eye[0], d.centre[1] - camera.eye[1], d.centre[2] - camera.eye[2]);
    const opaque = draws.filter((d) => d.mode === 'opaque');
    const blend = draws.filter((d) => d.mode === 'blend').sort((a, b) => dist(b) - dist(a));
    const additive = draws.filter((d) => d.mode === 'additive');
    const pass = (list, modeIndex, setup) => {
      setup();
      gl.uniform1i(loc.mode, modeIndex);
      for (const d of list) {
        gl.uniform1i(loc.hasColor, d.hasColor ? 1 : 0);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, d.albedo);
        gl.uniform1i(loc.hasLightmap, d.lightmap ? 1 : 0);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, d.lightmap ?? white);
        gl.bindVertexArray(d.vao);
        gl.drawElements(gl.TRIANGLES, d.count, gl.UNSIGNED_INT, 0);
      }
    };
    pass(opaque, 0, () => { gl.disable(gl.BLEND); gl.depthMask(true); if (opt.cullBackFaces) { gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); } else gl.disable(gl.CULL_FACE); });
    pass(blend, 1, () => { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.disable(gl.CULL_FACE); });
    pass(additive, 2, () => { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE); gl.depthMask(false); gl.disable(gl.CULL_FACE); });
    gl.depthMask(true); gl.disable(gl.BLEND); gl.bindVertexArray(null);
  }

  return { upload, render, stats, options: opt };
}

function attrib(gl, index, data, size, type, normalized) {
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(index);
  gl.vertexAttribPointer(index, size, type, normalized, 0, 0);
}

function makeTexture(gl, img, flipV = false) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flipV);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, img.width, img.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, img.rgba);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  const pot = (x) => (x & (x - 1)) === 0;
  if (pot(img.width) && pot(img.height)) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
  else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  return t;
}

function link(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}

// Column-major view-projection for a Z-up first-person camera (yaw around Z, pitch up).
export function fpsCamera(eye, yaw, pitch, { fov = 60, aspect = 16 / 9, near = 8, far = 60000 } = {}) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const f = [cy * cp, sy * cp, sp];
  const r = normalize(cross(f, [0, 0, 1])), up = cross(r, f);
  const view = [r[0], up[0], -f[0], 0, r[1], up[1], -f[1], 0, r[2], up[2], -f[2], 0, -dot(r, eye), -dot(up, eye), dot(f, eye), 1];
  const t = 1 / Math.tan((fov * Math.PI) / 360);
  const proj = [t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
  return { viewProj: new Float32Array(mul4(proj, view)), eye };
}

// Orthographic top-down view of a bounding box (Z up, +Y up on screen).
export function topCamera(min, max, aspect = 16 / 9) {
  const cx = (min[0] + max[0]) / 2, cy = (min[1] + max[1]) / 2;
  let hw = (max[0] - min[0]) / 2 * 1.05, hh = (max[1] - min[1]) / 2 * 1.05;
  if (hw / hh > aspect) hh = hw / aspect; else hw = hh * aspect;
  const n = -(max[2] + 1000), fz = -(min[2] - 1000); // looking down -Z
  const proj = [1 / hw, 0, 0, 0, 0, 1 / hh, 0, 0, 0, 0, -2 / (fz - n), 0, -cx / hw, -cy / hh, -(fz + n) / (fz - n), 1];
  return { viewProj: new Float32Array(proj), eye: [cx, cy, max[2] + 10000] };
}

function mul4(a, b) { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function normalize(a) { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); }
