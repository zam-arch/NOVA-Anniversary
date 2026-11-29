// COL (static collision soup) decoder + spatial queries usable by the engine.
// Format (all 21 files of the 1.0.6 data): u32 triangleCount, then triangleCount * 9 f32 (3 vertices).
// No per-triangle material/flags are stored; file size is exactly 4 + 36 * count.
import { Reader, FormatError } from './reader.js';

export function parseCol(bytes) {
  const r = new Reader(bytes);
  const count = r.u32(0);
  if (r.length !== 4 + 36 * count) throw new FormatError(`COL size ${r.length} != 4 + 36 * ${count}`, 0);
  const positions = new Float32Array(count * 9);
  for (let i = 0; i < count * 9; i++) {
    const v = r.view.getFloat32(4 + 4 * i, true);
    if (!Number.isFinite(v)) throw new FormatError('non-finite collision vertex', 4 + 4 * i);
    positions[i] = v;
  }
  return { triangleCount: count, positions };
}

export function encodeCol(positions) { // used by synthetic tests
  const n = positions.length / 9;
  if (!Number.isInteger(n)) throw new Error('positions must be a multiple of 9');
  const out = new Uint8Array(4 + positions.length * 4), v = new DataView(out.buffer);
  v.setUint32(0, n, true);
  positions.forEach((x, i) => v.setFloat32(4 + 4 * i, x, true));
  return out;
}

export function triangleStats(positions) {
  const n = positions.length / 9;
  let degenerate = 0, area = 0;
  const up = { floor: 0, wall: 0, ceiling: 0 };
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let t = 0; t < n; t++) {
    const p = positions.subarray(9 * t, 9 * t + 9);
    for (let k = 0; k < 9; k++) { const a = k % 3; if (p[k] < min[a]) min[a] = p[k]; if (p[k] > max[a]) max[a] = p[k]; }
    const nrm = triNormal(p);
    if (nrm.area < 1e-6) { degenerate++; continue; }
    area += nrm.area;
    const z = nrm.n[2]; // Z is up in source units (see docs)
    if (z > 0.7) up.floor++; else if (z < -0.7) up.ceiling++; else up.wall++;
  }
  return { triangles: n, degenerate, area, orientation: up, bounds: [min, max] };
}

function triNormal(p) {
  const ux = p[3] - p[0], uy = p[4] - p[1], uz = p[5] - p[2], vx = p[6] - p[0], vy = p[7] - p[1], vz = p[8] - p[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz);
  return { area: l / 2, n: l ? [nx / l, ny / l, nz / l] : [0, 0, 0] };
}

// Uniform grid over a triangle soup. Built once; queries are allocation-light.
export class TriangleGrid {
  constructor(positions, cell = 256) {
    this.positions = positions;
    this.cell = cell;
    this.count = positions.length / 9;
    this.cells = new Map();
    this.stamp = new Uint32Array(this.count);
    this.query = 0;
    for (let t = 0; t < this.count; t++) {
      const b = 9 * t, p = positions;
      const lx = Math.floor(Math.min(p[b], p[b + 3], p[b + 6]) / cell), hx = Math.floor(Math.max(p[b], p[b + 3], p[b + 6]) / cell);
      const ly = Math.floor(Math.min(p[b + 1], p[b + 4], p[b + 7]) / cell), hy = Math.floor(Math.max(p[b + 1], p[b + 4], p[b + 7]) / cell);
      const lz = Math.floor(Math.min(p[b + 2], p[b + 5], p[b + 8]) / cell), hz = Math.floor(Math.max(p[b + 2], p[b + 5], p[b + 8]) / cell);
      for (let x = lx; x <= hx; x++) for (let y = ly; y <= hy; y++) for (let z = lz; z <= hz; z++) {
        const k = key(x, y, z);
        let list = this.cells.get(k);
        if (!list) this.cells.set(k, (list = []));
        list.push(t);
      }
    }
  }

  #next() { if (++this.query === 0xffffffff) { this.stamp.fill(0); this.query = 1; } return this.query; }

  // Closest distance from point to any triangle within maxDistance (Infinity if none).
  nearest(x, y, z, maxDistance) {
    const c = this.cell, q = this.#next();
    const lx = Math.floor((x - maxDistance) / c), hx = Math.floor((x + maxDistance) / c);
    const ly = Math.floor((y - maxDistance) / c), hy = Math.floor((y + maxDistance) / c);
    const lz = Math.floor((z - maxDistance) / c), hz = Math.floor((z + maxDistance) / c);
    let best = Infinity, bestT = -1;
    for (let i = lx; i <= hx; i++) for (let j = ly; j <= hy; j++) for (let k = lz; k <= hz; k++) {
      const list = this.cells.get(key(i, j, k));
      if (!list) continue;
      for (const t of list) {
        if (this.stamp[t] === q) continue;
        this.stamp[t] = q;
        const d = pointTriangleDistance(x, y, z, this.positions, 9 * t);
        if (d < best) { best = d; bestT = t; }
      }
    }
    return best <= maxDistance ? { distance: best, triangle: bestT } : { distance: Infinity, triangle: -1 };
  }

  // Ray (origin, unit dir) against the soup; returns the first hit within maxT, or null.
  raycast(o, d, maxT) {
    let best = { t: Infinity, triangle: -1 };
    const c = this.cell, q = this.#next(), steps = Math.ceil(maxT / (c * 0.5)) + 1;
    for (let s = 0; s <= steps; s++) {
      const t0 = Math.min(maxT, s * c * 0.5);
      const bx = Math.floor((o[0] + d[0] * t0) / c), by = Math.floor((o[1] + d[1] * t0) / c), bz = Math.floor((o[2] + d[2] * t0) / c);
      for (let i = bx - 1; i <= bx + 1; i++) for (let j = by - 1; j <= by + 1; j++) for (let k = bz - 1; k <= bz + 1; k++) {
        const list = this.cells.get(key(i, j, k));
        if (!list) continue;
        for (const t of list) {
          if (this.stamp[t] === q) continue;
          this.stamp[t] = q;
          const h = rayTriangle(o, d, this.positions, 9 * t);
          if (h >= 0 && h <= maxT && h < best.t) best = { t: h, triangle: t };
        }
      }
      if (best.t <= t0) break;
    }
    return best.triangle < 0 ? null : best;
  }
}

// Numeric cell key (exact in float64); valid for |cell index| < 2^16.
function key(x, y, z) { return ((x + 65536) * 131072 + (y + 65536)) * 131072 + (z + 65536); }

// Möller–Trumbore, two-sided. Returns t or -1.
export function rayTriangle(o, d, p, b) {
  const e1x = p[b + 3] - p[b], e1y = p[b + 4] - p[b + 1], e1z = p[b + 5] - p[b + 2];
  const e2x = p[b + 6] - p[b], e2y = p[b + 7] - p[b + 1], e2z = p[b + 8] - p[b + 2];
  const hx = d[1] * e2z - d[2] * e2y, hy = d[2] * e2x - d[0] * e2z, hz = d[0] * e2y - d[1] * e2x;
  const a = e1x * hx + e1y * hy + e1z * hz;
  if (Math.abs(a) < 1e-12) return -1;
  const f = 1 / a, sx = o[0] - p[b], sy = o[1] - p[b + 1], sz = o[2] - p[b + 2];
  const u = f * (sx * hx + sy * hy + sz * hz);
  if (u < 0 || u > 1) return -1;
  const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
  const v = f * (d[0] * qx + d[1] * qy + d[2] * qz);
  if (v < 0 || u + v > 1) return -1;
  const t = f * (e2x * qx + e2y * qy + e2z * qz);
  return t >= 0 ? t : -1;
}

// Exact point–triangle distance (Ericson, Real-Time Collision Detection 5.1.5).
export function pointTriangleDistance(px, py, pz, p, b) {
  const ax = p[b], ay = p[b + 1], az = p[b + 2], bx = p[b + 3], by = p[b + 4], bz = p[b + 5], cx = p[b + 6], cy = p[b + 7], cz = p[b + 8];
  const abx = bx - ax, aby = by - ay, abz = bz - az, acx = cx - ax, acy = cy - ay, acz = cz - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  let qx, qy, qz;
  if (d1 <= 0 && d2 <= 0) { qx = ax; qy = ay; qz = az; } else {
    const bpx = px - bx, bpy = py - by, bpz = pz - bz;
    const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
    if (d3 >= 0 && d4 <= d3) { qx = bx; qy = by; qz = bz; } else {
      const vc = d1 * d4 - d3 * d2;
      if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); qx = ax + v * abx; qy = ay + v * aby; qz = az + v * abz; } else {
        const cpx = px - cx, cpy = py - cy, cpz = pz - cz;
        const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
        if (d6 >= 0 && d5 <= d6) { qx = cx; qy = cy; qz = cz; } else {
          const vb = d5 * d2 - d1 * d6;
          if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); qx = ax + w * acx; qy = ay + w * acy; qz = az + w * acz; } else {
            const va = d3 * d6 - d5 * d4;
            if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
              const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
              qx = bx + w * (cx - bx); qy = by + w * (cy - by); qz = bz + w * (cz - bz);
            } else {
              const den = 1 / (va + vb + vc), v = vb * den, w = vc * den;
              qx = ax + abx * v + acx * w; qy = ay + aby * v + acy * w; qz = az + abz * v + acz * w;
            }
          }
        }
      }
    }
  }
  return Math.hypot(px - qx, py - qy, pz - qz);
}
