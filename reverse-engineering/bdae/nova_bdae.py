"""Decodificador BDAE (BRES) independiente para N.O.V.A. Anniversary.

Lee mallas, grafo de escena, instancias, controladores de skinning y bancos de
animación de los archivos .bdae de N.O.V.A. 1 (iPad 1.0.6). No contiene datos del
juego: opera sobre copias locales aportadas por el usuario.

Convenciones verificadas contra datos originales (ver docs/BDAE-SKELETON.md):

* Matrices en convención de vector columna (p' = M @ p). Las matrices del archivo
  (bind shape e inverse bind) están en orden de columnas: se transponen al leerlas.
* La transformación local de un nodo es T @ R @ S, con R = matriz del cuaternión
  CONJUGADO del almacenado (x, y, z, w). El archivo guarda la rotación inversa.
* Skinning: v' = sum_i w_i * G[bone_i] @ IB[i] @ BSM @ v (lineal clásico).
* Pistas de animación: tiempos int32 en milisegundos; código de canal en el
  registro de destino (ver CHANNELS). Las pistas escalares sustituyen un solo eje.
"""
from __future__ import annotations

import hashlib
import math
import struct
from dataclasses import dataclass, field

import numpy as np

MAGIC = b"BRES\xfe\xff"

# Código de canal del registro de destino de una pista -> (tipo, ejes)
# Verificados con datos (este módulo) y con el ejecutable (hilo 4: switch en
# 0x292ae4). 6/7/8 no tienen implementación en el juego: se omiten.
CHANNELS = {
    1: ("translation", (0, 1, 2)),
    2: ("translation", (0,)),
    3: ("translation", (1,)),
    4: ("translation", (2,)),
    5: ("rotation", "quaternion"),
    6: ("unsupported", None),        # el juego devuelve NULL (hilo 4)
    7: ("unsupported", None),
    8: ("unsupported", None),        # 4 pistas casi nulas del jefe final; el juego las ignora
    # 9: ángulo escalar (rad) alrededor del eje del cuaternión actual del nodo
    # (el de reposo); +Y si es la identidad. Verificado: 81/81 pistas y banco _25.
    9: ("rotation", "angle"),
    10: ("scale", (0, 1, 2)),
    11: ("scale", (0,)),
    12: ("scale", (1,)),
    13: ("scale", (2,)),
    14: ("morph_weights", None),
    257: ("material", "offsetU"),
    258: ("material", "offsetV"),
    261: ("material", "repeatV"),
}


class BdaeError(ValueError):
    pass


def sha256(b) -> str:
    return hashlib.sha256(bytes(b)).hexdigest()


@dataclass
class Node:
    index: int
    name: str
    sid: str | None
    parent: int
    translation: np.ndarray
    rotation_stored: np.ndarray  # (x, y, z, w) tal como está en el archivo
    scale: np.ndarray
    instances: list = field(default_factory=list)  # [(kind, url)]
    offset: int = 0

    @property
    def trs(self) -> np.ndarray:
        return np.concatenate([self.translation, self.rotation_stored, self.scale])


@dataclass
class Mesh:
    name: str
    positions: np.ndarray        # (n, 3) float64
    stride: int
    attributes: list             # [{offset, type, bytes}]
    raw_vertices: bytes
    groups: list                 # [{material, indices(np.uint16)}]

    @property
    def indices(self) -> np.ndarray:
        if not self.groups:
            return np.zeros(0, np.uint16)
        return np.concatenate([g["indices"] for g in self.groups])


@dataclass
class Skin:
    name: str
    source: str                  # nombre de la malla ('#' eliminado)
    bind_shape: np.ndarray       # (4, 4) vector columna
    bone_sids: list
    inverse_bind: np.ndarray     # (nb, 4, 4) vector columna
    counts: np.ndarray           # (nv,) influencias por vértice
    joints: np.ndarray           # (ni,) índice de hueso local de la piel
    weights: np.ndarray          # (ni,) peso ya resuelto

    def dense_weights(self) -> np.ndarray:
        nv = len(self.counts)
        w = np.zeros((nv, len(self.bone_sids)))
        vi = np.repeat(np.arange(nv), self.counts)
        np.add.at(w, (vi, self.joints), self.weights)
        return w


@dataclass
class Track:
    name: str
    target: str
    channel: int
    times: np.ndarray            # int32 ms
    values: np.ndarray           # (keys, components) float32
    interpolation: int
    rest_axis: np.ndarray | None = None

    @property
    def kind(self):
        return CHANNELS.get(self.channel, ("unknown", None))[0]

    @property
    def axes(self):
        return CHANNELS.get(self.channel, ("unknown", None))[1]


@dataclass
class Clip:
    name: str
    start: int
    end: int


class BdaeFile:
    """Lector de bajo nivel con comprobación de límites."""

    def __init__(self, data: bytes):
        self.b = bytes(data)
        if self.b[:6] != MAGIC:
            raise BdaeError("cabecera BRES")
        if self.u(12) != len(self.b):
            raise BdaeError("longitud declarada")
        self.r = self.u(28)
        self.span(self.r, 0x74)
        self.sha256 = sha256(self.b)

    # -- primitivas -------------------------------------------------------
    def span(self, o, n):
        if o < 0 or n < 0 or o + n > len(self.b):
            raise BdaeError(f"fuera de límites {o:#x}+{n}")
        return memoryview(self.b)[o:o + n]

    def u(self, o):
        return struct.unpack_from("<I", self.span(o, 4))[0]

    def f(self, o, n):
        return np.frombuffer(self.span(o, 4 * n), "<f4").astype(np.float64)

    def name(self, o):
        if not 0 < o < len(self.b):
            raise BdaeError("puntero de nombre")
        e = self.b.find(b"\0", o, min(o + 1024, len(self.b)))
        if e < 0:
            raise BdaeError("nombre sin terminar")
        return self.b[o:e].decode("utf-8")

    def table(self, n, off, stride):
        if n:
            self.span(off, n * stride)
        return range(off, off + n * stride, stride)

    @staticmethod
    def colmajor(a) -> np.ndarray:
        return np.asarray(a, np.float64).reshape(-1, 4, 4).transpose(0, 2, 1)

    # -- mallas -----------------------------------------------------------
    def meshes(self) -> dict:
        out = {}
        for e in self.table(self.u(self.r + 0x4C), self.u(self.r + 0x50), 16):
            name = self.name(self.u(e))
            if self.u(e + 8) != 0:
                continue  # 1 = spline, otros pendientes
            out[name] = self._mesh(name, self.u(e + 12))
        return out

    def _mesh(self, name, d):
        u = self.u
        n = u(d + 4)
        v = u(d + 8)
        stride, c = u(v), u(v + 4)
        if not n or not 1 <= c <= 32 or not 12 <= stride <= 256:
            raise BdaeError("descriptor de vértices")
        offsets = [u(p) for p in self.table(c, u(v + 8), 4)]
        types = [u(p) for p in self.table(c, u(v + 16), 4)]
        if offsets[0] != 0 or types[0] != 6:
            raise BdaeError("posición no en offset 0")
        so = sorted(offsets)
        attrs = [{"offset": o, "type": t,
                  "bytes": next((x - o for x in so if x > o), stride - o)}
                 for o, t in zip(offsets, types)]
        raw = bytes(self.span(u(v + 28), n * stride))
        pos = np.ndarray((n, 3), "<f4", buffer=raw, strides=(stride, 4)).astype(np.float64)
        if not np.isfinite(pos).all():
            raise BdaeError("posición no finita")
        groups = []
        for g in self.table(u(d + 12), u(d + 16), 60):
            cnt = u(g + 24)
            ix = np.frombuffer(self.span(u(g + 28), 2 * cnt), "<u2").copy()
            if cnt != 3 * u(g + 8) or (cnt and int(ix.max()) >= n):
                raise BdaeError("índices de triángulo")
            groups.append({"material": self.name(u(g + 4)), "indices": ix})
        return Mesh(name, pos, stride, attrs, raw, groups)

    # -- escena -----------------------------------------------------------
    def nodes(self) -> list:
        sc = self.u(self.r + 0x70)
        nodes: list = []
        if not sc:
            return nodes
        seen = set()

        def walk(o, parent):
            if o in seen:
                raise BdaeError("nodo repetido")
            seen.add(o)
            a = struct.unpack("<20I", self.span(o, 80))
            t = np.frombuffer(self.span(o + 12, 40), "<f4").astype(np.float64)
            if not np.isfinite(t).all():
                raise BdaeError("transformación no finita")
            inst = []
            for k in range(a[16]):
                # entrada de 8 bytes {tipo, puntero}; la URL está en puntero+4
                # (verificado en los 2 nodos del IPA con varias instancias).
                io = a[17] + 8 * k
                kind, p = self.u(io), self.u(io + 4)
                url = self.u(p + 4) if p else 0
                inst.append((kind, self.name(url).lstrip("#") if url else None))
            n = Node(len(nodes), self.name(a[0]), self.name(a[2]) if a[2] else None,
                     parent, t[0:3], t[3:7], t[7:10], inst, o)
            nodes.append(n)
            for c in self.table(a[14], a[15], 80):
                walk(c, n.index)

        self.span(sc, 16)
        for o in self.table(self.u(sc + 8), self.u(sc + 12), 80):
            walk(o, -1)
        return nodes

    # -- controladores ------------------------------------------------------
    def skins(self) -> dict:
        out = {}
        u = self.u
        for e in self.table(u(self.r + 0x54), u(self.r + 0x58), 12):
            if u(e) != 0:
                continue  # 1 = morph
            name, o = self.name(u(e + 4)), u(e + 8)
            nb, nw, nv, ni = u(o + 0x44), u(o + 0x54), u(o + 0x5C), u(o + 0x64)
            shape = self.colmajor(self.f(o + 4, 16))[0]
            ib = self.colmajor(self.f(u(o + 0x50), 16 * nb))
            sids = [self.name(u(p)) for p in self.table(nb, u(o + 0x48), 4)]
            w = self.f(u(o + 0x58), nw)
            counts = np.frombuffer(self.span(u(o + 0x60), nv), "u1").astype(np.int64)
            pairs = np.frombuffer(self.span(u(o + 0x68), 2 * ni), "<u2").reshape(-1, 2).astype(np.int64)
            if ni % 2 or counts.sum() != ni // 2 or (ni and (pairs[:, 0].max() >= nb or pairs[:, 1].max() >= nw)):
                raise BdaeError("tabla de influencias")
            out[name] = Skin(name, self.name(u(o)).lstrip("#"), shape, sids, ib,
                             counts, pairs[:, 0], w[pairs[:, 1]])
        return out

    # -- animación ----------------------------------------------------------
    def tracks(self) -> list:
        u = self.u
        out = []
        for q in self.table(u(self.r + 0x10), u(self.r + 0x14), 36):
            a = struct.unpack("<9I", self.span(q, 36))
            tg = struct.unpack("<5I", self.span(a[6], 20))
            d = struct.unpack("<8I", self.span(a[2], 32))
            n, nvals = d[1], d[4]
            if not n or nvals % n:
                raise BdaeError("cardinalidad de pista")
            ts = np.frombuffer(self.span(d[2], 4 * n), "<i4").copy()
            vs = np.frombuffer(self.span(d[5], 4 * nvals), "<f4").reshape(n, -1).astype(np.float64)
            if (np.diff(ts) < 0).any() or not np.isfinite(vs).all():
                raise BdaeError("pista desordenada o no finita")
            out.append(Track(self.name(a[0]), self.name(tg[1]), tg[2], ts, vs, d[6]))
        return out

    def clips(self) -> list:
        u = self.u
        out = []
        for q in self.table(u(self.r + 0x1C), u(self.r + 0x20), 12):
            c = Clip(self.name(u(q)), u(q + 4), u(q + 8))
            if c.end < c.start:
                raise BdaeError("clip negativo")
            out.append(c)
        return out


# ---------------------------------------------------------------------------
# Matemática de pose (independiente del lector)

def quat_matrix(x, y, z, w) -> np.ndarray:
    n = math.sqrt(x * x + y * y + z * z + w * w)
    if n < 1e-12:
        raise BdaeError("cuaternión nulo")
    x, y, z, w = x / n, y / n, z / n, w / n
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ])


def local_matrix(t, q_stored, s) -> np.ndarray:
    """T @ R(conj(q_stored)) @ S en convención de vector columna."""
    m = np.eye(4)
    m[:3, :3] = quat_matrix(-q_stored[0], -q_stored[1], -q_stored[2], q_stored[3]) @ np.diag(s)
    m[:3, 3] = t
    return m


def scalar_rotation_axis(rest_q_stored, channel: int) -> np.ndarray:
    """Eje fijo de una pista escalar de rotación (canales 7/8/9).

    Verificado en las 81 pistas escalares del IPA cuyo nodo tiene rotación de
    reposo no nula: el eje es el del cuaternión de reposo almacenado (puede ser
    -Z, -X, -Y...), no un eje cartesiano fijo. Si el reposo es la identidad el
    ejecutable usa +Y (CQuaternionAngle, 0x29bbf8, hilo 4).
    """
    v = np.asarray(rest_q_stored[:3], np.float64)
    n = np.linalg.norm(v)
    if n > 1e-6:
        return v / n
    return np.array([0.0, 1.0, 0.0])  # 0x29bbf8: +Y si no hay rotación previa


def axis_angle_stored(axis, angle: float) -> np.ndarray:
    """Cuaternión en convención de archivo para un valor escalar de rotación.

    El valor es el ángulo del cuaternión tal como se almacena:
    q = (eje * sin(a/2), cos(a/2)). Verificado con IMP_collector_anim (canal 9)
    frente a IMP_collector_anim_25 (canal 5, misma animación): error < 1e-7 rad
    en los 85 instantes con clave común.
    """
    if isinstance(axis, (int, np.integer)):
        e = np.zeros(3)
        e[axis] = 1.0
        axis = e
    return np.r_[np.asarray(axis, np.float64) * math.sin(angle / 2), math.cos(angle / 2)]


def sample_track(tr: Track, t: float) -> np.ndarray:
    ts, vs = tr.times, tr.values
    j = int(np.searchsorted(ts, t, side="right"))
    if j == 0:
        return vs[0].copy()
    if j >= len(ts):
        return vs[-1].copy()
    a, b = vs[j - 1], vs[j]
    span = float(ts[j] - ts[j - 1])
    f = 0.0 if span <= 0 else (t - ts[j - 1]) / span
    if tr.channel == 5:
        return slerp_irrlicht(a, b, f)
    return (1 - f) * a + f * b


def slerp_irrlicht(a, b, f):
    """SLERP como CQuaternion::slerp (0x2996c0): niega si dot<0; lerp normalizado si 1-dot<0.05."""
    a = np.asarray(a, np.float64)
    b = np.asarray(b, np.float64)
    d = float(np.dot(a, b))
    if d < 0:
        b, d = -b, -d
    if 1 - d < 0.05:
        q = (1 - f) * a + f * b
        return q / np.linalg.norm(q)
    th = math.acos(min(1.0, d))
    s = math.sin(th)
    return (math.sin((1 - f) * th) / s) * a + (math.sin(f * th) / s) * b


class Rig:
    """Esqueleto + pieles + instancias rígidas de un modelo."""

    def __init__(self, model: BdaeFile):
        self.file = model
        self.nodes = model.nodes()
        self.meshes = model.meshes()
        self.skins = model.skins()
        self.parents = [n.parent for n in self.nodes]
        self.by_name = {}
        for n in self.nodes:
            self.by_name.setdefault(n.name, []).append(n.index)
        self.by_sid = {}
        for n in self.nodes:
            if n.sid:
                self.by_sid.setdefault(n.sid, []).append(n.index)
        for i, p in enumerate(self.parents):
            if not -1 <= p < i:
                raise BdaeError("jerarquía no topológica")

    def rest_pose(self) -> np.ndarray:
        return np.array([n.trs for n in self.nodes])

    def bind(self, tracks: list):
        """Vincula pistas a nodos. Devuelve (vinculadas, omitidas[(nombre, motivo)])."""
        bound, skipped = [], []
        for tr in tracks:
            ids = self.by_name.get(tr.target, [])
            kind, axes = CHANNELS.get(tr.channel, ("unknown", None))
            if len(ids) != 1:
                skipped.append((tr.name, "nodo ausente o ambiguo"))
            elif kind not in ("translation", "rotation", "scale"):
                skipped.append((tr.name, f"canal {tr.channel} ({kind}) no aplicable a nodo"))
            elif tr.values.shape[1] != {"quaternion": 4, "angle": 1}.get(axes, len(axes) if isinstance(axes, tuple) else -1):
                skipped.append((tr.name, "componentes no coinciden con el canal"))
            else:
                if axes == "angle":
                    tr.rest_axis = scalar_rotation_axis(self.nodes[ids[0]].rotation_stored, tr.channel)
                bound.append((ids[0], tr))
        return bound, skipped

    def pose_at(self, bound, t, rest=None) -> np.ndarray:
        local = self.rest_pose() if rest is None else rest.copy()
        for i, tr in bound:
            v = sample_track(tr, t)
            axes = tr.axes
            if tr.kind == "translation":
                local[i, list(axes)] = v
            elif tr.kind == "scale":
                local[i, [7 + a for a in axes]] = v
            elif axes == "quaternion":
                local[i, 3:7] = v
            else:
                local[i, 3:7] = axis_angle_stored(tr.rest_axis, float(v[0]))
        return local

    def globals(self, local) -> np.ndarray:
        g = np.empty((len(local), 4, 4))
        for i, p in enumerate(self.parents):
            m = local_matrix(local[i, 0:3], local[i, 3:7], local[i, 7:10])
            g[i] = m if p < 0 else g[p] @ m
        return g

    def skin_bones(self, skin: Skin) -> list:
        out = []
        for s in skin.bone_sids:
            ids = self.by_sid.get(s, [])
            if len(ids) != 1:
                raise BdaeError(f"hueso {s} no resuelto")
            out.append(ids[0])
        return out

    def skin_matrices(self, skin: Skin, g) -> np.ndarray:
        return g[self.skin_bones(skin)] @ skin.inverse_bind @ skin.bind_shape

    def deform(self, skin: Skin, g) -> np.ndarray:
        v = self.meshes[skin.source].positions
        if len(v) != len(skin.counts):
            raise BdaeError("vértices de piel y malla no coinciden")
        m = self.skin_matrices(skin, g)
        vi = np.repeat(np.arange(len(v)), skin.counts)
        vh = np.c_[v, np.ones(len(v))]
        out = np.zeros((len(v), 4))
        np.add.at(out, vi, np.einsum("nij,nj->ni", m[skin.joints], vh[vi]) * skin.weights[:, None])
        wsum = np.bincount(vi, weights=skin.weights, minlength=len(v))
        # el juego divide por la suma de pesos si difiere de 1 (0x2c06ec, hilo 4)
        return out[:, :3] / wsum[:, None]

    def rigid_instances(self, g) -> dict:
        """Mallas instanciadas directamente en nodos (piezas rígidas)."""
        out = {}
        for n in self.nodes:
            for kind, url in n.instances:
                if kind == 3 and url in self.meshes:
                    v = self.meshes[url].positions
                    out[(n.name, url)] = (g[n.index] @ np.c_[v, np.ones(len(v))].T).T[:, :3]
        return out


def edge_ratio(mesh: Mesh, ref: np.ndarray, posed: np.ndarray, min_len=1.0):
    ix = mesh.indices.reshape(-1, 3).astype(np.int64)
    e = np.unique(np.sort(np.concatenate([ix[:, [0, 1]], ix[:, [0, 2]], ix[:, [1, 2]]]), axis=1), axis=0)
    L = np.linalg.norm(ref[e[:, 0]] - ref[e[:, 1]], axis=1)
    keep = L > min_len
    e, L = e[keep], L[keep]
    return e, np.linalg.norm(posed[e[:, 0]] - posed[e[:, 1]], axis=1) / L


def similarity_fit(a, b, allow_scale=False):
    """Mejor transformación rígida (o semejanza) de a sobre b. Devuelve (rms, escala, residuo)."""
    ca, cb = a.mean(0), b.mean(0)
    x, y = a - ca, b - cb
    U, S, Vt = np.linalg.svd(x.T @ y)
    d = np.sign(np.linalg.det(U @ Vt))
    D = np.diag([1, 1, d])
    R = U @ D @ Vt
    s = (S * np.diag(D)).sum() / (x * x).sum() if allow_scale else 1.0
    fit = s * x @ R + cb
    res = np.linalg.norm(fit - b, axis=1)
    return float(np.sqrt((res ** 2).mean())), float(s), res
