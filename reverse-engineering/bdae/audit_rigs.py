"""Auditoría reproducible de esqueletos, pieles y bancos de animación.

Uso:
    python reverse-engineering/bdae/audit_rigs.py [--ipa RUTA] [--out local/bdae-audit]

Escribe sólo métricas (sin geometría ni datos originales) en el directorio de
salida, que por defecto está en local/ (ignorado por Git).
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from nova_bdae import CHANNELS, BdaeFile, Rig, edge_ratio, similarity_fit  # noqa: E402
from ipa_source import IpaSource, file_sha256, locate_ipa, REPO  # noqa: E402

CHARACTERS = {
    "Marine": ("marine_2_mesh", ["marine_2_anims", "marine_2_anims_25"]),
    "Grunt": ("grunt_mesh", ["grunt_anims", "grunt_anims_25"]),
    "Fiend": ("fiend_mesh", ["fiend_anims", "fiend_anims_25"]),
    "IMP Collector": ("IMP_collector_mesh", ["IMP_collector_anim", "IMP_collector_anim_25"]),
    "Heavy Daemon": ("heavy_daemon_mesh", ["heavy_daemon_anims"]),
    "Red Daemon": ("red_daemon_mesh", ["red_daemon_anim", "red_daemon_anim_25"]),
    "Spider Boss": ("spider_boss_mesh", ["spider_boss_anims"]),
    "Final Boss": ("final_boss_mesh", ["final_boss_anims"]),
}

# Poses horneadas del IPA con la misma topología que la piel principal del marine.
BAKED = {
    "marine_postura_death": "postura_death",
    "marine_postura_death2": "caught_to_onground",
    "marine_postura_death3": "postura_death3",
    "marine_wounded_static": None,
}

V0112_CHANNELS = {1, 5, 10}  # canales que aplicaba recover112 (sólo TRS completo)


def rigid_transform(a, b):
    ca, cb = a.mean(0), b.mean(0)
    U, _, Vt = np.linalg.svd((a - ca).T @ (b - cb))
    d = np.sign(np.linalg.det(U @ Vt))
    R = (U @ np.diag([1, 1, d]) @ Vt).T
    M = np.eye(4)
    M[:3, :3] = R
    M[:3, 3] = cb - R @ ca
    return M


def baked_validation(src: IpaSource):
    """Valida pesos, bind shape e inverse bind con las poses horneadas del marine."""
    rig = Rig(BdaeFile(src.bdae("entities", "marine_2_mesh")))
    skin = rig.skins["Marin-mesh-skin"]
    mesh = rig.meshes[skin.source]
    W = skin.dense_weights()
    bones = rig.skin_bones(skin)
    v = mesh.positions
    vb = (skin.bind_shape @ np.c_[v, np.ones(len(v))].T).T[:, :3]
    anim = BdaeFile(src.bdae("entities", "marine_2_anims"))
    clips = {c.name: c for c in anim.clips()}
    results = {}
    for name, clip in BAKED.items():
        b = BdaeFile(src.bdae("entities", name))
        tm = next(iter(b.meshes().values()))
        tgt = tm.positions
        row = {"vertices": len(tgt), "same_topology": bool(np.array_equal(tm.indices, mesh.indices))}
        # La métrica de aristas de v0.112 aplicada a la propia pose original horneada
        _, ratio = edge_ratio(mesh, vb, tgt)
        row["v0112_metric_on_original_pose"] = {"alerts": int(((ratio > 2) | (ratio < 0.5)).sum()),
                                                "worst_ratio": float(max(ratio.max(), 1 / ratio.min()))}
        # 1) LBS + pesos: transformaciones por hueso estimadas con vértices rígidos
        Ms = {j: rigid_transform(vb[W[:, j] > 0.99], tgt[W[:, j] > 0.99])
              for j in range(len(bones)) if (W[:, j] > 0.99).sum() >= 4}
        per_bone = {rig.nodes[bones[j]].name: float(np.sqrt((np.linalg.norm(
            (M @ np.c_[vb[W[:, j] > 0.99], np.ones((W[:, j] > 0.99).sum())].T).T[:, :3] - tgt[W[:, j] > 0.99],
            axis=1) ** 2).mean())) for j, M in Ms.items()}
        testable = np.array([all(W[i, j] == 0 or j in Ms for j in range(len(bones))) for i in range(len(v))])
        blended = testable & (W.max(1) < 0.99)
        pred = sum(W[:, j:j + 1] * (M @ np.c_[vb, np.ones(len(v))].T).T[:, :3] for j, M in Ms.items())
        err = np.linalg.norm(pred - tgt, axis=1)
        row.update(bones_estimated=len(Ms), bones=len(bones), per_bone_rigid_rms_max=max(per_bone.values()),
                   blended_vertices=int(blended.sum()), lbs_max_error=float(err[blended].max()),
                   lbs_median_error=float(np.median(err[blended])))
        # 2) Convención de cuaternión: mejor instante del clip con ambas hipótesis
        if clip:
            c = clips[clip]
            for label, conj in (("conjugado", True), ("directo", False)):
                bound, _ = rig.bind(anim.tracks())
                best = (1e18, None)
                for t in range(c.start, c.end + 1, 1 if c.end - c.start < 300 else 8):
                    local = rig.pose_at(bound, t)
                    if not conj:
                        local[:, 3:6] *= -1
                    rms = similarity_fit(rig.deform(skin, rig.globals(local)), tgt)[0]
                    best = min(best, (rms, t))
                row[f"rms_{label}"] = best[0]
                row[f"time_{label}"] = best[1]
            # 3) diferencia angular por hueso frente a la pose horneada
            bound, _ = rig.bind(anim.tracks())
            G = rig.globals(rig.pose_at(bound, row["time_conjugado"]))
            ours = rig.skin_matrices(skin, G) @ np.linalg.inv(skin.bind_shape)
            ref = min(Ms)
            X = Ms[ref] @ np.linalg.inv(ours[ref])
            ang = []
            for j, M in Ms.items():
                D = np.linalg.inv(X @ ours[j]) @ M
                ang.append(float(np.degrees(np.arccos(np.clip((np.trace(D[:3, :3]) - 1) / 2, -1, 1)))))
            row["max_bone_rotation_error_deg"] = max(ang)
        results[name] = row
    return results


def audit_character(src, label, model, banks, step_ms=50):
    rig = Rig(BdaeFile(src.bdae("entities", model)))
    g_rest = rig.globals(rig.rest_pose())
    out = {"model": model, "sha256": rig.file.sha256, "nodes": len(rig.nodes), "meshes": len(rig.meshes), "skins": {}, "rigid_instances": [],
           "banks": {}}
    for n in rig.nodes:
        for kind, url in n.instances:
            if kind == 3 and url in rig.meshes:
                out["rigid_instances"].append({"node": n.name, "mesh": url})
    main = None
    for name, skin in rig.skins.items():
        bones = rig.skin_bones(skin)
        bind_globals = np.linalg.inv(skin.inverse_bind)
        rest_err = np.abs(g_rest[bones] - bind_globals).max()
        wsum = np.bincount(np.repeat(np.arange(len(skin.counts)), skin.counts), weights=skin.weights)
        out["skins"][name] = {"bones": len(bones), "vertices": int(len(skin.counts)),
                              "max_influences": int(skin.counts.max()),
                              "weight_sum_error": float(np.abs(wsum - 1).max()),
                              "rest_equals_bind_max_abs": float(rest_err),
                              "bind_shape_det": float(np.linalg.det(skin.bind_shape[:3, :3]))}
        if main is None or len(skin.counts) > len(main.counts):
            main = skin
    for bank in banks:
        try:
            a = BdaeFile(src.bdae("entities", bank))
        except KeyError:
            continue
        tracks, clips = a.tracks(), a.clips()
        bound, skipped = rig.bind(tracks)
        legacy = [(i, t) for i, t in bound if t.channel in V0112_CHANNELS]
        channels = {}
        for t in tracks:
            channels[str(t.channel)] = channels.get(str(t.channel), 0) + 1
        row = {"tracks": len(tracks), "bound": len(bound), "bound_v0112_equivalent": len(legacy),
               "skipped": skipped, "channels": channels, "clips": {}}
        if main is not None:
            mesh = rig.meshes[main.source]
            bind_pos = (main.bind_shape @ np.c_[mesh.positions, np.ones(len(mesh.positions))].T).T[:, :3]
            for c in clips:
                times = np.arange(c.start, c.end + 1, step_ms) if c.end > c.start else [c.start]
                stats = {}
                for mode, bnd in (("corregido", bound), ("v0112", legacy)):
                    worst, alerts, diff = 1.0, 0, 0.0
                    for t in times:
                        y = rig.deform(main, rig.globals(rig.pose_at(bnd, t)))
                        _, r = edge_ratio(mesh, bind_pos, y)
                        worst = max(worst, float(r.max()), float(1 / r.min()))
                        alerts += int(((r > 2) | (r < 0.5)).sum())
                    stats[mode] = {"worst_ratio": worst, "alerts": alerts}
                # diferencia de pose entre modos (unidades del modelo)
                d = 0.0
                for t in times[:: max(1, len(times) // 4)]:
                    ya = rig.deform(main, rig.globals(rig.pose_at(bound, t)))
                    yb = rig.deform(main, rig.globals(rig.pose_at(legacy, t)))
                    d = max(d, float(np.linalg.norm(ya - yb, axis=1).max()))
                stats["max_vertex_delta_vs_v0112"] = d
                row["clips"][c.name] = {"start": c.start, "end": c.end, **stats}
        else:
            # Modelo solo rígido (jefe final): los clips existen igualmente; se mide la
            # extensión de la caja envolvente de todas las piezas para detectar piezas
            # que salgan disparadas (valores no finitos o desplazamientos absurdos).
            def extent(local):
                pts = np.concatenate(list(rig.rigid_instances(rig.globals(local)).values()))
                return pts, float(np.linalg.norm(pts.max(0) - pts.min(0)))
            _, rest_ext = extent(rig.rest_pose())
            for c in clips:
                times = np.arange(c.start, c.end + 1, step_ms) if c.end > c.start else [c.start]
                worst, finite = 0.0, True
                for t in times:
                    pts, e = extent(rig.pose_at(bound, t))
                    finite &= bool(np.isfinite(pts).all())
                    worst = max(worst, e / rest_ext)
                row["clips"][c.name] = {"start": c.start, "end": c.end, "rigid_parts": len(out["rigid_instances"]),
                                        "max_extent_ratio_vs_rest": worst, "finite": finite}
        out["banks"][bank] = row
    return out


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--ipa", type=Path, default=None)
    ap.add_argument("--out", type=Path, default=REPO / "local" / "bdae-audit")
    ap.add_argument("--only", default=None, help="un personaje")
    a = ap.parse_args(argv)
    ipa = a.ipa or locate_ipa()
    if ipa is None:
        sys.exit("No se encontró el IPA local (local/originals/nova-ipad-1.0.6.ipa o NOVA_IPA)")
    src = IpaSource(ipa)
    a.out.mkdir(parents=True, exist_ok=True)
    report = {"source_sha256": file_sha256(ipa), "baked_validation": baked_validation(src), "characters": {}}
    for label, (model, banks) in CHARACTERS.items():
        if a.only and a.only != label:
            continue
        report["characters"][label] = audit_character(src, label, model, banks)
        print(label, "ok", flush=True)
    (a.out / "bdae-rig-audit.json").write_text(json.dumps(report, indent=1, ensure_ascii=False))
    print(json.dumps(report["baked_validation"], indent=1))


if __name__ == "__main__":
    main()
