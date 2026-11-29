"""Reference re-implementation of the animation and skinning arithmetic observed
in the NovaHD 1.0.6 executable (Glitch engine, an Irrlicht derivative).

Written from the observed behaviour, not copied: each function names the
routine whose behaviour it reproduces so the claim can be re-checked with
`nova_static.py BIN disasm ADDR`. Pure Python, no dependencies, meant as an
oracle for the JavaScript engine tests.

Matrices are 16-float lists in the engine's memory order: column-major with
column vectors, translation in m[12], m[13], m[14] (verified in the absolute
transform update at 0x28adb8 and the bounding-box transform at 0x28aba4).
Quaternions are (x, y, z, w) in memory.
"""
from __future__ import annotations

import bisect
import math

IDENTITY = [1.0, 0, 0, 0, 0, 1.0, 0, 0, 0, 0, 1.0, 0, 0, 0, 0, 1.0]


def mat_mul(a, b):
    """a * b for column-major matrices (0x28adb8: Absolute = Parent * Relative)."""
    out = [0.0] * 16
    for c in range(4):
        for r in range(4):
            out[4 * c + r] = sum(a[4 * k + r] * b[4 * c + k] for k in range(4))
    return out


def transform_point(m, p):
    return [m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r] for r in range(3)]


def transform_vector(m, v):
    return [m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] for r in range(3)]


def local_matrix(pos, quat, scale):
    """Relative transform of a scene node (0x28b750).

    The engine writes m[0]=1-2(yy+zz), m[4]=2(xy+zw), m[8]=2(xz-yw), ...,
    i.e. the transpose of the textbook Hamilton matrix of (x, y, z, w). This
    equals the textbook matrix of the conjugate (-x, -y, -z, w). Columns 0, 1, 2
    are then multiplied by scale x, y, z (M = T * R * S) unless |s-1| < 1e-6.
    The quaternion is used as stored, without normalisation.
    """
    x, y, z, w = quat
    m = [
        1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 0.0,
        2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 0.0,
        2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), 0.0,
        float(pos[0]), float(pos[1]), float(pos[2]), 1.0,
    ]
    eps = 1e-6
    if any(abs(s - 1.0) >= eps for s in scale):
        for c in range(3):
            for r in range(3):
                m[4 * c + r] *= scale[c]
    return m


def slerp(q1, q2, t):
    """Quaternion interpolation (0x2994b0, called by every CQuaternion track).

    dot < 0 negates q1. If dot+1 > 0.05: spherical when 1-dot >= 0.05, else
    normalised linear blend. If dot+1 <= 0.05 the engine interpolates towards
    the perpendicular (-y1, x1, -w1, z1) using sin(pi*(0.5-t)), sin(pi*t).
    """
    q1 = list(q1)
    dot = sum(a * b for a, b in zip(q1, q2))
    if dot < 0:
        q1 = [-v for v in q1]
        dot = -dot
    if dot + 1.0 > 0.05:
        if 1.0 - dot >= 0.05:
            theta = math.acos(dot)
            inv = 1.0 / math.sin(theta)
            a = math.sin(theta * (1.0 - t)) * inv
            b = math.sin(theta * t) * inv
            return [a * p + b * q for p, q in zip(q1, q2)]
        out = [(1.0 - t) * p + t * q for p, q in zip(q1, q2)]
        n = sum(v * v for v in out)
        if n != 1.0:
            k = 1.0 / math.sqrt(n)
            out = [v * k for v in out]
        return out
    # dot+1 <= 0.05 only happens when the dot is still negative after the
    # flip, i.e. never for finite input; kept for completeness.
    a = math.sin(math.pi * (0.5 - t))
    b = math.sin(math.pi * t)
    x, y, z, w = q1
    perp = [-y, x, -w, z]
    return [a * p + b * q for p, q in zip(q1, perp)]


def find_key(times, t):
    """Binary search of the track sampler (0x28e250): last key i with
    times[i] <= t, or 0 when t precedes every key. Times are int milliseconds."""
    i = bisect.bisect_right(times, t) - 1
    return max(0, i)


def sample(times, values, comps, t, kind="linear", interpolate=True):
    """Sample one track at integer time t (ms).

    kind: 'linear' (CPosition*, CFloat, CVector3d, CWeight...), 'slerp'
    (CQuaternion) or 'angle' (CQuaternionAngle, returns the scalar angle).
    Exact key hit, last key, or interpolation disabled: key value.
    Otherwise fraction (t - t_i) / (t_{i+1} - t_i) clamped to [0, 1].
    """
    n = len(times)
    if n == 0:
        raise ValueError("empty track")
    i = find_key(times, t)
    key = lambda k: list(values[k * comps:(k + 1) * comps])
    if t == times[i] or i == n - 1 or not interpolate:
        return key(i)
    f = (t - times[i]) / float(times[i + 1] - times[i])
    f = 0.0 if f < 0 else (1.0 if f > 1.0 else f)
    a, b = key(i), key(i + 1)
    if kind == "slerp":
        return slerp(a, b, f)
    return [p + (q - p) * f for p, q in zip(a, b)]


def angle_quaternion(angle, current):
    """CQuaternionAngle (0x29bbf8): radians, axis taken from the xyz of the
    node's current rotation when its length > 1e-6 and |w| <= 1, else +Y.
    Result (axis*sin(a/2), cos(a/2))."""
    x, y, z, w = current
    n = math.sqrt(x * x + y * y + z * z)
    if abs(n) > 1e-6 and -1.0 <= w <= 1.0:
        ax = (x / n, y / n, z / n)
    else:
        ax = (0.0, 1.0, 0.0)
    s, c = math.sin(angle * 0.5), math.cos(angle * 0.5)
    return [ax[0] * s, ax[1] * s, ax[2] * s, c]


# Track type code (u32 at +8 of the structure referenced by +0x18 of each
# 36-byte animation record) -> engine class, from the switch at 0x292ae4
# (index = code - 1, 261 entries). Codes 6, 7 and 8 fall to the default case,
# which returns NULL: such tracks are not instantiated by this factory.
TRACK_TYPES = {
    1: ("CPosition", "translation", 3),
    2: ("CPositionX", "translation.x", 1),
    3: ("CPositionY", "translation.y", 1),
    4: ("CPositionZ", "translation.z", 1),
    5: ("CQuaternion", "rotation", 4),
    9: ("CQuaternionAngle", "rotation.angle", 1),
    10: ("CPosition", "scale", 3),
    11: ("CPositionX", "scale.x", 1),
    12: ("CPositionY", "scale.y", 1),
    13: ("CPositionZ", "scale.z", 1),
    14: ("CWeight", "morph.weight", 1),
    16: ("CLightColor", "light.color", None),
    20: ("CVisibility", "visibility", None),
    257: ("CTextureTransform", "uv.offsetU", 1),
    258: ("CTextureTransform", "uv.offsetV", 1),
    259: ("CTextureTransform", "uv.?", 1),
    260: ("CTextureTransform", "uv.?", 1),
    261: ("CTextureTransform", "uv.repeatV", 1),
}
UNSUPPORTED_TRACK_CODES = (6, 7, 8)


def skin_palette(joint_abs, inverse_bind, bind_shape, bind_shape_applied=False):
    """Bone matrices (0x2c0190): P_i = J_i * IB_i, then * BSM unless the mesh
    flag at +0x26 says the bind shape is already applied."""
    pal = []
    for j, ib in zip(joint_abs, inverse_bind):
        p = mat_mul(j, ib)
        if not bind_shape_applied:
            p = mat_mul(p, bind_shape)
        pal.append(p)
    return pal


def skin_vertex(palette, position, normal, influences):
    """CPU skinning of one vertex (0x2c06ec).

    influences: list of (bone index, weight). Zero weights are skipped. The
    sum of the used weights divides the result when it is not exactly 1, so
    unnormalised weights are tolerated. A vertex without influences becomes
    NaN. Normals use the 3x3 part and are not renormalised.
    """
    if not influences:
        nan = float("nan")
        return [nan] * 3, [nan] * 3
    p = [0.0] * 3
    nrm = [0.0] * 3
    total = 0.0
    for bone, w in influences:
        if w == 0:
            continue
        m = palette[bone]
        total += w
        tp = transform_point(m, position)
        tn = transform_vector(m, normal)
        for k in range(3):
            p[k] += w * tp[k]
            nrm[k] += w * tn[k]
    if total != 1.0:
        inv = 1.0 / total
        p = [v * inv for v in p]
        nrm = [v * inv for v in nrm]
    return p, nrm


def timeline_ms(seconds):
    """CTimelineController (0x2c1f04) keeps seconds as float and hands the
    tracks int(seconds * 1000): key times are integer milliseconds."""
    return int(seconds * 1000.0)
