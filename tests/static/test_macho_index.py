"""Synthetic Mach-O: parser, indexer, assertions, field accesses, switches, RTTI."""
import unittest

import _paths  # noqa: F401
from armindex import Index, build_report, norm_src
from machobuild import sample_image
from macho32 import MachO, MachOError
from rtti import demangle_type, recover


class MachOTests(unittest.TestCase):
    def setUp(self):
        self.im, self.info = sample_image()
        self.m = MachO(self.im.build())

    def test_header_and_sections(self):
        self.assertEqual(self.m.cputype, 12)
        self.assertFalse(self.m.encrypted)
        self.assertEqual(self.m.section("__text").addr, 0x1000)
        self.assertEqual(self.m.cstring_at(self.info["path"]), "/Users/dev/proj/src/Game/Entities/Door.cpp")
        self.assertIsNone(self.m.cstring_at(self.info["path"] + 10000))

    def test_import_stubs(self):
        st = self.m.import_stubs()
        self.assertEqual(st[self.im.stub("_printf")], "_printf")
        self.assertEqual(st[self.im.stub("___assert_rtn")], "___assert_rtn")

    def test_rejects_garbage(self):
        with self.assertRaises(MachOError):
            MachO(b"\0" * 64)

    def test_encrypted_refused(self):
        with self.assertRaises(ValueError):
            Index(MachO(self.im.build(encrypted=True)))


class IndexTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.im, cls.info = sample_image()
        cls.m = MachO(cls.im.build())
        cls.idx = Index(cls.m)

    def test_function_starts(self):
        for k in ("f1", "f2", "f3"):
            self.assertIn(self.info[k], self.idx.func_starts)

    def test_literal_pool_not_code(self):
        self.assertIn(self.info["path"], [v for _, _, _, v in self.idx.ldr_lits])
        slot = next(s for _, _, s, v in self.idx.ldr_lits if v == self.info["path"])
        self.assertIn(slot, self.idx.literal_slots)

    def test_assert_decoding(self):
        a = self.idx.asserts()
        self.assertEqual(len(a), 1)
        self.assertEqual(a[0]["line"], 42)
        self.assertEqual(a[0]["function"], self.info["f1"])
        self.assertTrue(a[0]["expr"].startswith("pNode"))
        self.assertTrue(a[0]["file"].endswith("Door.cpp"))

    def test_report_attribution(self):
        rep = build_report(self.idx)
        row = next(r for r in rep["functions"] if int(r["start"], 16) == self.info["f1"])
        self.assertEqual(row["files"], ["Game/Entities/Door.cpp"])
        self.assertIn("_printf", row["imports"])
        f2 = next(r for r in rep["functions"] if int(r["start"], 16) == self.info["f2"])
        self.assertIn("0x%x" % self.info["f1"], f2["callees"])

    def test_field_accesses_follow_aliases(self):
        acc = {(x["off"], x["op"], x["width"], x["fp"]) for x in self.idx.mem_accesses(self.info["f2"])}
        self.assertEqual(acc, {(8, "ld", 4, False), (16, "ld", 4, True), (6, "st", 2, False), (3, "ld", 1, False)})

    def test_vfp_literal(self):
        self.assertTrue(any(w == 4 for _, _, w in self.idx.vldr_lits))

    def test_jump_table(self):
        jt = self.idx.jump_tables()
        self.assertEqual(len(jt), 1)
        self.assertEqual(list(jt[0]["cases"].values()), self.info["cases"])
        self.assertEqual(jt[0]["default"], self.info["default"])

    def test_norm_src(self):
        self.assertEqual(norm_src("GameStates/Menu/../../IO/Audio/SoundManager.h"), "IO/Audio/SoundManager.h")
        self.assertEqual(norm_src("Io/Audio/x.h"), "IO/Audio/x.h")


class RttiTests(unittest.TestCase):
    def test_demangle(self):
        self.assertEqual(demangle_type("N3irr5scene10ISceneNodeE"), "irr::scene::ISceneNode")
        self.assertEqual(demangle_type("13CSceneManager"), "CSceneManager")
        self.assertIsNone(demangle_type("N3irr99xE"))
        self.assertIsNone(demangle_type("hello"))

    def test_vtable_recovery(self):
        im, info = sample_image()
        r = recover(MachO(im.build()))
        self.assertEqual(r["types"][info["typeinfo"]], "irr::scene::CTestNode")
        vt = r["vtables"]["irr::scene::CTestNode"]
        self.assertEqual(vt["funcs"], [info["f1"], info["f2"]])
        self.assertEqual(vt["address_point"], info["vtable"] + 8)


if __name__ == "__main__":
    unittest.main()
