"""Catálogo de modelos animados del IPA: emparejamiento malla↔banco y clips.

python reverse-engineering/bdae/catalog.py [--out local/bdae-catalog]

Emparejamiento objetivo, sin heurística de nombres de archivo: un banco se
asocia a un modelo del mismo paquete cuando todos los destinos de sus pistas de
nodo existen en el grafo de escena del modelo. Escribe JSON con nombres y
métricas (sin geometría) en local/ y un resumen Markdown.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from nova_bdae import CHANNELS, BdaeFile, Rig  # noqa: E402
from ipa_source import IpaSource, file_sha256, locate_ipa, REPO  # noqa: E402

NODE_KINDS = {"translation", "rotation", "scale"}


def model_info(rig: Rig):
    skins = {}
    for name, s in rig.skins.items():
        try:
            bones = rig.skin_bones(s)
            unresolved = 0
        except Exception:
            bones, unresolved = [], 1
        m = rig.meshes.get(s.source)
        skins[name] = {"vertices": int(len(s.counts)), "bones": len(s.bone_sids), "unresolved": unresolved,
                       "mesh_found": m is not None and m.positions.shape[0] == len(s.counts),
                       "max_influences": int(s.counts.max()) if len(s.counts) else 0,
                       "mirrored": bool(np.linalg.det(s.bind_shape[:3, :3]) < 0)}
    rigid = [{"node": n.name, "mesh": url} for n in rig.nodes for kind, url in n.instances
             if kind == 3 and url in rig.meshes]
    instanced = {url for n in rig.nodes for _, url in n.instances}
    orphan = sorted(m for m in rig.meshes if m not in instanced and m not in {s.source for s in rig.skins.values()})
    dummies = [n.name for n in rig.nodes if not n.instances and not n.sid
               and any(k in n.name.lower() for k in ("dummy", "fire", "muzzle", "point", "effect", "gun", "weapon", "pivot"))]
    return {"nodes": len(rig.nodes), "skins": skins, "rigid_instances": rigid, "uninstanced_meshes": orphan,
            "attachment_candidates": dummies}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--ipa", type=Path)
    ap.add_argument("--out", type=Path, default=REPO / "local" / "bdae-catalog")
    a = ap.parse_args(argv)
    ipa = a.ipa or locate_ipa()
    if ipa is None:
        sys.exit("IPA local no encontrado")
    src = IpaSource(ipa)
    a.out.mkdir(parents=True, exist_ok=True)
    catalog = {"source_sha256": file_sha256(ipa), "packs": {}}
    for pack in src.pack_names():
        files = {}
        for name in src.bdae_names(pack):
            try:
                files[name] = BdaeFile(src.bdae(pack, name))
            except Exception as e:  # registrar, no ocultar
                catalog.setdefault("errors", []).append({"pack": pack, "file": name, "error": str(e)})
        models, banks = {}, {}
        for name, f in files.items():
            try:
                rig = Rig(f)
            except Exception as e:
                catalog.setdefault("errors", []).append({"pack": pack, "file": name, "error": str(e)})
                continue
            if rig.skins or any(k == 3 and u in rig.meshes for n in rig.nodes for k, u in n.instances):
                models[name] = (rig, model_info(rig))
            tracks = f.tracks()
            node_tracks = [t for t in tracks if CHANNELS.get(t.channel, ("?",))[0] in NODE_KINDS]
            if node_tracks:
                banks[name] = (tracks, node_tracks, f.clips())
        pack_rows = {}
        for mname, (rig, info) in models.items():
            row = dict(info)
            row["banks"] = {}
            for bname, (tracks, node_tracks, clips) in banks.items():
                targets = {t.target for t in node_tracks}
                found = sum(1 for t in targets if len(rig.by_name.get(t, [])) == 1)
                if found != len(targets):
                    continue
                bound, skipped = rig.bind(tracks)
                row["banks"][bname] = {
                    "tracks": len(tracks), "bound": len(bound),
                    "skipped": sorted({r for _, r in skipped}),
                    "clips": [{"name": c.name, "start": c.start, "end": c.end} for c in clips],
                }
            pack_rows[mname] = row
        catalog["packs"][pack] = {"models": pack_rows,
                                  "unpaired_banks": sorted(b for b in banks if not any(b in r["banks"] for r in pack_rows.values()))}
    (a.out / "catalog.json").write_text(json.dumps(catalog, indent=1, ensure_ascii=False))
    # resumen legible
    lines = ["| Paquete | Modelo | Pieles (vért.) | Rígidas | Bancos | Clips |", "|---|---|---|---|---|---|"]
    for pack, p in catalog["packs"].items():
        for m, r in p["models"].items():
            if not r["skins"] and not r["banks"]:
                continue
            sk = ", ".join(f"{v['vertices']}" + ("ᴹ" if v["mirrored"] else "") for v in r["skins"].values())
            nclips = sum(len(b["clips"]) for b in r["banks"].values())
            lines.append(f"| {pack} | {m} | {sk or '—'} | {len(r['rigid_instances'])} | {', '.join(r['banks']) or '—'} | {nclips} |")
    (a.out / "catalog.md").write_text("\n".join(lines) + "\n")
    print("\n".join(lines))
    print("errores:", len(catalog.get("errors", [])))
    for pack, p in catalog["packs"].items():
        if p["unpaired_banks"]:
            print("sin emparejar", pack, p["unpaired_banks"][:40])


if __name__ == "__main__":
    main()
