// Row-major 4x4 matrices (same layout as engine/skin56-runtime.js: m[3], m[7], m[11] = translation).
// TRS records in BDAE nodes and LVL records are 10 floats: tx ty tz qx qy qz qw sx sy sz.

export const IDENTITY = Object.freeze([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

// conjugate=true reproduces the convention used by skin56TRS (rotation by q*),
// conjugate=false the plain rotation. Which one is original is measured, not assumed
// (see tools/map-audit.mjs, "conventions").
export function trsMatrix(t, { conjugate = false } = {}) {
  if (!t || t.length !== 10 || !t.every(Number.isFinite)) throw new Error('invalid TRS');
  let [x, y, z, w] = t.slice(3, 7);
  const n = Math.hypot(x, y, z, w);
  if (n < 1e-9) throw new Error('zero quaternion');
  x /= n; y /= n; z /= n; w /= n;
  if (conjugate) { x = -x; y = -y; z = -z; }
  const [a, b, c] = t.slice(7);
  return [
    (1 - 2 * (y * y + z * z)) * a, 2 * (x * y - z * w) * b, 2 * (x * z + y * w) * c, t[0],
    2 * (x * y + z * w) * a, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z - x * w) * c, t[1],
    2 * (x * z - y * w) * a, 2 * (y * z + x * w) * b, (1 - 2 * (x * x + y * y)) * c, t[2],
    0, 0, 0, 1,
  ];
}

export function mul(a, b) {
  const m = new Array(16).fill(0);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[i * 4 + k] * b[k * 4 + j];
    m[i * 4 + j] = s;
  }
  return m;
}

export function transformPoint(m, x, y, z) {
  return [
    m[0] * x + m[1] * y + m[2] * z + m[3],
    m[4] * x + m[5] * y + m[6] * z + m[7],
    m[8] * x + m[9] * y + m[10] * z + m[11],
  ];
}

// Normal transform = inverse-transpose of the upper 3x3, renormalised.
export function normalMatrix(m) {
  const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-20) throw new Error('singular matrix');
  // inverse transpose: cofactor matrix / det
  return [
    A / det, B / det, C / det,
    -(b * i - c * h) / det, (a * i - c * g) / det, -(a * h - b * g) / det,
    (b * f - c * e) / det, -(a * f - c * d) / det, (a * e - b * d) / det,
  ];
}

export function determinant3(m) {
  return m[0] * (m[5] * m[10] - m[6] * m[9]) - m[1] * (m[4] * m[10] - m[6] * m[8]) + m[2] * (m[4] * m[9] - m[5] * m[8]);
}
