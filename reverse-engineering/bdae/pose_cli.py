"""Imprime en JSON la pose deformada de una piel (para comparar implementaciones).

python reverse-engineering/bdae/pose_cli.py MODELO.bdae [ANIM.bdae] PIEL t1 [t2 ...]
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from nova_bdae import BdaeFile, Rig  # noqa: E402


def main(argv):
    model = argv[0]
    anim = argv[1] if argv[1].endswith('.bdae') else None
    rest = argv[2:] if anim else argv[1:]
    skin_name, times = rest[0], [float(t) for t in rest[1:]]
    rig = Rig(BdaeFile(Path(model).read_bytes()))
    bound, skipped = rig.bind(BdaeFile(Path(anim).read_bytes()).tracks()) if anim else ([], [])
    skin = rig.skins[skin_name]
    out = {"skipped": [s[0] for s in skipped], "poses": []}
    for t in times:
        out["poses"].append(rig.deform(skin, rig.globals(rig.pose_at(bound, t))).ravel().tolist())
    print(json.dumps(out))


if __name__ == "__main__":
    main(sys.argv[1:])
