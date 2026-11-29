"""Checks against the user's local, authorised copy (skipped when absent).

Place the IPA at local/originals/nova-ipad-1.0.6.ipa (or the Mach-O at
local/originals/NovaHD). Nothing from it is written or printed.
"""
import io
import struct
import unittest
import zipfile

import _paths
from _paths import LOCAL_BIN, LOCAL_IPA

BIN_SHA256 = "a50e03be4b305e965cb4b52a2c7194bcffa0e232418431158dfaffefa0627b18"
HAVE = LOCAL_BIN.exists() or LOCAL_IPA.exists()


def load():
    from nova_static import Session, load_binary
    path = LOCAL_BIN if LOCAL_BIN.exists() else LOCAL_IPA
    return Session(path)


@unittest.skipUnless(HAVE, "local executable not present")
class BinaryFacts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.s = load()

    def floats_in(self, start):
        end = self.s.idx.func_end(start)
        return {round(struct.unpack("<f", self.s.m.read(slot, 4))[0], 6)
                for va, slot, w in self.s.idx.vldr_lits if start <= va < end and w == 4}

    def ints_in(self, start):
        end = self.s.idx.func_end(start)
        return {val for va, _, _, val in self.s.idx.ldr_lits if start <= va < end}

    def test_identity(self):
        self.assertEqual(self.s.m.file_sha256, BIN_SHA256)
        self.assertEqual(self.s.m.encryption["cryptid"], 0)

    def test_decoders_match_capstone_on_text(self):
        try:
            import capstone
        except ImportError:
            self.skipTest("capstone not installed")
        from armindex import dec_branch
        md = capstone.Cs(capstone.CS_ARCH_ARM, capstone.CS_MODE_ARM)
        idx = self.s.idx
        checked = 0
        for i in range(0, len(idx.words), 3):
            va = idx.addr(i)
            if va in idx.literal_slots:
                continue
            w = idx.words[i]
            b = dec_branch(w, va)
            if not b or b[0] != "bl":
                continue
            ins = next(md.disasm(w.to_bytes(4, "little"), va), None)
            self.assertIsNotNone(ins)
            self.assertTrue(ins.mnemonic.startswith("bl") and not ins.mnemonic.startswith("blx"), hex(va))
            self.assertEqual(int(ins.op_str.lstrip("#"), 16), b[1], hex(va))
            checked += 1
        self.assertGreater(checked, 10000)

    def test_rtti_classes(self):
        vt = self.s.rtti["vtables"]
        for k in ("irr::scene::CColladaSkinnedMesh", "irr::collada::animation_track::CQuaternion",
                  "irr::scene::CColladaBinaryFileLoader", "irr::collada::CTimelineController"):
            self.assertIn(k, vt)

    def test_assert_sites(self):
        a = self.s.idx.asserts()
        self.assertGreater(len(a), 2900)
        self.assertTrue(any(x.get("file", "").endswith("Game/Level/Level_LOAD.cpp") for x in a))

    def test_bres_relocation_routine(self):
        start = 0x2c19ac
        cmps = [w & 0xFFF for va in range(start, start + 0x40, 4)
                for w in [self.s.idx.word_at(va)] if (w & 0x0FF00000) == 0x03500000]
        self.assertEqual(cmps[:4], [0x42, 0x52, 0x45, 0x53])

    def test_slerp_and_timeline_constants(self):
        self.assertTrue({1.0, 0.05, 0.5, 3.141593} <= self.floats_in(0x2994b0))
        self.assertIn(1000.0, self.floats_in(0x2c1f04))
        self.assertIn(1000.0, self.floats_in(0x2c1dc8))

    def test_cipher_constants(self):
        self.assertTrue({0x19660D, 0x3C6EF35F} <= self.ints_in(0x1c884c))
        self.assertIn(0x2F297182, self.ints_in(0x66a4))

    def test_track_factory_switch(self):
        from glitch_ref import TRACK_TYPES, UNSUPPORTED_TRACK_CODES
        jt = self.s.idx.jump_tables(0x292ae4, self.s.idx.func_end(0x292ae4))
        self.assertEqual(len(jt), 1)
        cases, default = jt[0]["cases"], jt[0]["default"]
        self.assertEqual(len(cases), 0x105)
        for code in UNSUPPORTED_TRACK_CODES:
            self.assertEqual(cases[code - 1], default)
        vtp = self.s.vtable_points()
        lits = {va: v for va, _, _, v in self.s.idx.ldr_lits}
        for code, (cls, _, _) in TRACK_TYPES.items():
            t = cases[code - 1]
            found = None
            for va in range(t, t + 4 * 40, 4):
                name = vtp.get(lits.get(va))
                if name and "@" not in name:
                    found = name.split("::")[-1]
                if self.s.idx.word_at(va) == 0xE8BD80B0:  # pop {r4, r5, r7, pc}
                    break
            self.assertEqual(found, cls, "track code %d" % code)


@unittest.skipUnless(LOCAL_IPA.exists(), "local IPA not present")
class IpaData(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.files = []
        with zipfile.ZipFile(LOCAL_IPA) as z:
            for n in z.namelist():
                if n.endswith(".pack"):
                    with zipfile.ZipFile(io.BytesIO(z.read(n))) as p:
                        cls.files += [(n + ":" + f, p.read(f)) for f in p.namelist()
                                      if f.endswith((".bdae", ".bin"))]

    def test_every_bdae_relocation_table(self):
        import bres_reloc as br
        bdae = [(n, b) for n, b in self.files if n.endswith(".bdae")]
        self.assertEqual(len(bdae), 1271)
        for n, b in bdae:
            st = br.check(b)
            self.assertEqual(st["table_offset"], 0x20, n)
            self.assertTrue(st["root_is_pointer"], n)

    def test_track_codes_known(self):
        from glitch_ref import TRACK_TYPES, UNSUPPORTED_TRACK_CODES
        import bres_reloc as br
        seen = set()
        for n, b in self.files:
            if not n.endswith(".bdae"):
                continue
            u = lambda o: struct.unpack_from("<I", b, o)[0]
            slots = set(br.pointer_slots(b))
            r = u(0x1C)
            for k in range(u(r + 16)):
                q = u(r + 20) + 36 * k
                self.assertIn(q + 0x18, slots)
                seen.add(u(u(q + 0x18) + 8))
        self.assertTrue(seen <= set(TRACK_TYPES) | set(UNSUPPORTED_TRACK_CODES), seen)

    def test_encrypted_xml(self):
        import gl_crypt
        enc = [(n, b) for n, b in self.files if n.endswith(".bin") and "strings" not in n]
        self.assertGreaterEqual(len(enc), 50)
        for n, b in enc:
            d = gl_crypt.decrypt(b)
            text = d.decode("utf-16") if d[:2] == b"\xff\xfe" else d.decode("utf-8")
            self.assertTrue(text.lstrip("﻿\r\n\t ").startswith("<"), n)
            self.assertTrue(text.rstrip("\r\n\t \0").endswith(">"), n)


if __name__ == "__main__":
    unittest.main()
