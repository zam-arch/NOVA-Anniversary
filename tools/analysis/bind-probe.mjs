// Bind-pose consistency probe. For a skinned model, the rest pose must reproduce the bind pose:
//   G_i(rest) · inverseBind_i ≈ I   (when bindShape is folded separately)
// VALID ONLY when node rest transforms equal the bind pose. In the N.O.V.A. IPA they do not
// (differences up to 116 units, verified by the BDAE thread), so for real data compare against the
// baked poses instead. The conjugated skin56TRS convention is certified that way. Uses the real skin56 runtime
// for the current convention and independent re-implementations for the alternatives.
import {loadLegacy} from '../lib/legacy.mjs';

const mul = (a, b) => { const m = Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) m[i * 4 + j] += a[i * 4 + k] * b[k * 4 + j]; return m; };
const transpose = m => [0, 4, 8, 12, 1, 5, 9, 13, 2, 6, 10, 14, 3, 7, 11, 15].map(i => m[i]);

/** Independent TRS → row-major column-vector matrix; conj=true reproduces skin56TRS. */
export function trs(t, {conj = false} = {}) {
  let [x, y, z, w] = t.slice(3, 7); const n = Math.hypot(x, y, z, w); x /= n; y /= n; z /= n; w /= n;
  if (conj) { x = -x; y = -y; z = -z; }
  const [a, b, c] = t.slice(7);
  return [(1 - 2 * (y * y + z * z)) * a, 2 * (x * y - z * w) * b, 2 * (x * z + y * w) * c, t[0],
    2 * (x * y + z * w) * a, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z - x * w) * c, t[1],
    2 * (x * z - y * w) * a, 2 * (y * z + x * w) * b, (1 - 2 * (x * x + y * y)) * c, t[2], 0, 0, 0, 1];
}

export const CONVENTIONS = {
  // current runtime: conjugated quaternion, parent·local, inverseBind stored row-major
  'runtime-skin56': {local: null, order: 'parent-local', ib: m => m},
  'standard-quat': {local: t => trs(t), order: 'parent-local', ib: m => m},
  'runtime-ib-transposed': {local: null, order: 'parent-local', ib: transpose},
  'standard-ib-transposed': {local: t => trs(t), order: 'parent-local', ib: transpose},
  'runtime-local-parent': {local: null, order: 'local-parent', ib: m => m},
};

function globals(f, local, conv, TRS) {
  const g = [];
  for (let i = 0; i < local.length; i++) {
    const m = (conv.local ?? TRS)(local[i]), p = f.parents[i];
    g.push(p < 0 ? m : conv.order === 'parent-local' ? mul(g[p], m) : mul(m, g[p]));
  }
  return g;
}

const dev = m => { let d = 0; for (let i = 0; i < 16; i++) d = Math.max(d, Math.abs(m[i] - (i % 5 === 0 ? 1 : 0))); return d; };

/** @param f skin56-shaped data (see AssetStore.toSkin56). Returns residuals per convention, best first. */
export function probeBind(f, {conventions = Object.keys(CONVENTIONS)} = {}) {
  const {fn, plain} = loadLegacy();
  const TRS = t => plain(fn('skin56TRS')(t));
  const out = [];
  for (const name of conventions) {
    const conv = CONVENTIONS[name];
    let maxDev = 0, sumDev = 0, err = null;
    try {
      const g = globals(f, f.rest, conv, TRS);
      f.boneNodes.forEach((node, i) => { const d = dev(mul(g[node], conv.ib(f.inverseBind[i]))); maxDev = Math.max(maxDev, d); sumDev += d; });
    } catch (e) { err = e.message; }
    out.push({convention: name, maxDeviation: maxDev, meanDeviation: f.boneNodes.length ? sumDev / f.boneNodes.length : 0, error: err});
  }
  return out.sort((a, b) => (a.error ? 1 : 0) - (b.error ? 1 : 0) || a.maxDeviation - b.maxDeviation);
}

/** Same check through the actual runtime path: skin56Pose(rest) must equal bindShape·positions. */
export function restPoseDrift(f) {
  const {fn, plain} = loadLegacy();
  const g = plain(fn('skin56Globals')(f, f.rest));
  const posed = plain(fn('skin56Pose')(f, g));
  const B = f.bindShape;
  let max = 0;
  f.positions.forEach((v, i) => {
    const e = [0, 1, 2].map(a => B[a * 4] * v[0] + B[a * 4 + 1] * v[1] + B[a * 4 + 2] * v[2] + B[a * 4 + 3]);
    max = Math.max(max, Math.hypot(...e.map((x, k) => x - posed[i][k])));
  });
  return {maxVertexDrift: max, vertices: f.positions.length};
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const {readFileSync} = await import('node:fs');
  const f = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  console.log(JSON.stringify({conventions: probeBind(f), runtime: restPoseDrift(f)}, null, 2));
}
