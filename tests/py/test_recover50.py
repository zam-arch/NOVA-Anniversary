"""Unit tests for reverse-engineering/recover50.py using synthetic BRES fixtures only.
Run: python -m unittest discover -s tests/py   (needs NumPy)
"""
import gzip
import json
import subprocess
import sys
import tempfile
import unittest
import importlib.util
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
from bres_fixture import build_bdae, build_ipa  # noqa: E402

spec = importlib.util.spec_from_file_location('recover50', ROOT / 'reverse-engineering' / 'recover50.py')
recover50 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(recover50)


class BdaeParser(unittest.TestCase):
    def test_header_and_length(self):
        b = build_bdae()
        recover50.Bdae(b)
        with self.assertRaisesRegex(ValueError, 'BRES header or length'):
            recover50.Bdae(b + b'\0')
        with self.assertRaisesRegex(ValueError, 'BRES header or length'):
            recover50.Bdae(b'XXXX' + b[4:])

    def test_mesh(self):
        x = recover50.Bdae(build_bdae())
        e = x.u(x.r + 0x50)
        self.assertEqual(x.name(x.u(e)), 'part_synthetic')
        m = x.mesh(e, export=True)
        self.assertEqual((m['vertices'], m['triangles'], m['stride']), (4, 2, 20))
        self.assertEqual(m['bounds'], [[0.0, 0.0, 0.0], [1.0, 1.0, 0.0]])
        self.assertEqual(m['groups'][0]['material'], 'mat_synthetic')
        self.assertEqual([a['bytes'] for a in m['attributes']], [12, 8])

    def test_bad_index_rejected(self):
        x = recover50.Bdae(build_bdae(bad_index=True))
        with self.assertRaisesRegex(ValueError, 'triangle indices'):
            x.mesh(x.u(x.r + 0x50))

    def test_tracks(self):
        tracks, clips = recover50.Bdae(build_bdae()).tracks()
        self.assertEqual(len(tracks), 1)
        t = tracks[0]
        self.assertEqual((t['name'], t['keys'], t['components'], t['first'], t['last']), ('Bone_A-node-rotation', 3, 4, 0, 20))
        self.assertEqual(clips, [{'name': 'idle', 'start': 0, 'end': 20}])

    def test_decreasing_time_rejected(self):
        with self.assertRaisesRegex(ValueError, 'time order'):
            recover50.Bdae(build_bdae(decreasing_time=True)).tracks()


class Cli(unittest.TestCase):
    def test_end_to_end_synthetic_ipa(self):
        ipa = build_ipa({'synthetic.pack': {'a.bdae': build_bdae(), 'b.bdae': build_bdae(animation=False), 'c.bdae': b'not bres', 'note.xml': b'<x/>'}})
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / 'syn.ipa'
            p.write_bytes(ipa)
            r = subprocess.run([sys.executable, '-I', str(ROOT / 'reverse-engineering' / 'recover50.py'), str(p), '--out', str(Path(d) / 'out')], capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stderr)
            inv = json.loads((Path(d) / 'out' / 'recovery50-inventory.json').read_text())
            s = inv['summary']
            self.assertEqual(s['bdae_files'], 3)
            self.assertEqual(s['file_errors'], 1)
            self.assertEqual(s['triangular_buffers_verified'], 2)
            self.assertEqual(s['animation_files_verified'], 1)
            self.assertEqual(s['keys'], 3)
            anims = json.load(gzip.open(Path(d) / 'out' / 'recovery50-animations.json.gz', 'rt'))
            self.assertEqual(anims[0]['path'], 'synthetic/a.bdae')


if __name__ == '__main__':
    unittest.main()
