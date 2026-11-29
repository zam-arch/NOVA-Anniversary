"""Pruebas contra la copia local autorizada del IPA (se omiten si no está).

python -m unittest discover -s tests/python -v
Ruta: local/originals/nova-ipad-1.0.6.ipa o variable NOVA_IPA.
"""
import collections
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "reverse-engineering" / "bdae"))
from nova_bdae import CHANNELS, BdaeFile, Rig, sample_track, similarity_fit  # noqa: E402
from ipa_source import IpaSource, locate_ipa  # noqa: E402
from audit_rigs import baked_validation  # noqa: E402

IPA = locate_ipa()


@unittest.skipIf(IPA is None, "IPA local no disponible")
class OriginalData(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.src = IpaSource(IPA)  # verifica SHA-256 de la versión 1.0.6
        cls.baked = baked_validation(cls.src)

    def load(self, name, pack="entities"):
        return BdaeFile(self.src.bdae(pack, name))

    def test_baked_poses_certify_skinning(self):
        """Pesos, bind shape e inverse bind reproducen las poses horneadas del IPA."""
        for name, row in self.baked.items():
            self.assertTrue(row["same_topology"], name)
            self.assertLess(row["lbs_max_error"], 0.01, name)
            self.assertLess(row["per_bone_rigid_rms_max"], 0.01, name)

    def test_baked_poses_certify_quaternion_convention(self):
        for name in ("marine_postura_death", "marine_postura_death3"):
            row = self.baked[name]
            self.assertLess(row["max_bone_rotation_error_deg"], 0.1, name)
            self.assertLess(row["rms_conjugado"] * 5, row["rms_directo"], name)

    def test_v0112_edge_metric_flags_original_poses(self):
        """La métrica de aristas rojas de v0.112 marca alertas en poses originales: no es prueba de error."""
        self.assertTrue(all(r["v0112_metric_on_original_pose"]["alerts"] > 0 for r in self.baked.values()))

    def test_channel_9_matches_quaternion_bank(self):
        """IMP_collector_anim (canal 9) == IMP_collector_anim_25 (canal 5) en claves comunes."""
        rig = Rig(self.load("IMP_collector_mesh"))
        skin = max(rig.skins.values(), key=lambda s: len(s.counts))
        ba, sa = rig.bind(self.load("IMP_collector_anim").tracks())
        bb, sb = rig.bind(self.load("IMP_collector_anim_25").tracks())
        self.assertEqual((sa, sb), ([], []))
        self.assertIn(9, {t.channel for _, t in ba})
        common = set.intersection(*[set(t.times.tolist()) for _, t in ba + bb])
        self.assertGreater(len(common), 50)
        for t in sorted(common)[::5]:
            ya = rig.deform(skin, rig.globals(rig.pose_at(ba, t)))
            yb = rig.deform(skin, rig.globals(rig.pose_at(bb, t)))
            self.assertLess(np.abs(ya - yb).max(), 1e-3, t)

    def test_all_track_channels_known(self):
        counts = collections.Counter()
        for pack in self.src.pack_names():
            for name in self.src.bdae_names(pack):
                for t in BdaeFile(self.src.bdae(pack, name)).tracks():
                    self.assertIn(t.channel, CHANNELS, t.name)
                    counts[t.channel] += 1
        self.assertEqual(sum(counts.values()), 2582)
        self.assertEqual(counts[2] + counts[3] + counts[4], 353)
        self.assertEqual(counts[9] + counts[8], 92)
        self.assertEqual(counts[11] + counts[12] + counts[13], 22)

    def test_scalar_translation_first_key_matches_rest_axis(self):
        rig = Rig(self.load("spider_boss_mesh"))
        bound, _ = rig.bind(self.load("spider_boss_anims").tracks())
        n = 0
        for i, tr in bound:
            if tr.channel in (2, 3, 4):
                axis = tr.channel - 2
                self.assertAlmostEqual(tr.values[0, 0], rig.nodes[i].translation[axis], places=3)
                n += 1
        self.assertGreater(n, 15)

    def test_all_character_banks_bind(self):
        for model, bank in [("marine_2_mesh", "marine_2_anims"), ("grunt_mesh", "grunt_anims"),
                            ("fiend_mesh", "fiend_anims"), ("heavy_daemon_mesh", "heavy_daemon_anims"),
                            ("red_daemon_mesh", "red_daemon_anim"), ("spider_boss_mesh", "spider_boss_anims")]:
            rig = Rig(self.load(model))
            bound, skipped = rig.bind(self.load(bank).tracks())
            self.assertEqual(skipped, [], model)
            skin = max(rig.skins.values(), key=lambda s: len(s.counts))
            for c in self.load(bank).clips()[:5]:
                y = rig.deform(skin, rig.globals(rig.pose_at(bound, (c.start + c.end) / 2)))
                self.assertTrue(np.isfinite(y).all())

    def test_final_boss_rigid_parts(self):
        rig = Rig(self.load("final_boss_mesh"))
        parts = rig.rigid_instances(rig.globals(rig.rest_pose()))
        self.assertEqual(len(parts), 34)
        bound, skipped = rig.bind(self.load("final_boss_anims").tracks())
        self.assertEqual(sorted({r for _, r in skipped}), ["canal 8 (unsupported) no aplicable a nodo"])
        self.assertEqual(len(bound), 60)


if __name__ == "__main__":
    unittest.main()
