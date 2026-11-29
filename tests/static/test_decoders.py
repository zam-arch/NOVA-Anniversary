"""Hand-encoded A32 words against the decoders, cross-checked with Capstone."""
import random
import unittest

import _paths  # noqa: F401
from armindex import dec_branch, dec_ldr_literal, dec_mem, dec_mov_imm, dec_push, is_return
from machobuild import bl, ldr_lit, vldr_lit

try:
    import capstone
except ImportError:  # pragma: no cover
    capstone = None


class DecoderTests(unittest.TestCase):
    def test_bl_roundtrip(self):
        for insn, tgt in ((0x1000, 0x2000), (0x8000, 0x1000), (0x300000, 0x3C2F04)):
            self.assertEqual(dec_branch(bl(insn, tgt), insn), ("bl", tgt, False))

    def test_ldr_literal(self):
        self.assertEqual(dec_ldr_literal(ldr_lit(3, 0x1000, 0x1100), 0x1000), (3, 0x1100))
        self.assertEqual(dec_ldr_literal(ldr_lit(0, 0x1100, 0x1004), 0x1100), (0, 0x1004))

    def test_mov_imm_rotated(self):
        self.assertEqual(dec_mov_imm(0xE3A03C01), (3, 0x100))   # mov r3, #0x100
        self.assertEqual(dec_mov_imm(0xE3A035FE), (3, 0x3F800000))  # mov r3, #0x3f800000
        self.assertEqual(dec_mov_imm(0xE3E00000), (0, 0xFFFFFFFF))  # mvn r0, #0

    def test_push_pop(self):
        self.assertTrue(dec_push(0xE92D4090) & (1 << 14))
        self.assertTrue(is_return(0xE8BD8090))
        self.assertTrue(is_return(0xE12FFF1E))
        self.assertFalse(is_return(0xE8BD0090))

    def test_mem_forms(self):
        self.assertEqual(dec_mem(0xE1D430F6)["width"], 2)  # ldrsh r3, [r4, #6]
        self.assertTrue(dec_mem(0xE1D430F6)["signed"])
        self.assertEqual(dec_mem(0xE5D43003)["width"], 1)  # ldrb
        self.assertEqual(dec_mem(0xE5104004)["off"], -4)  # ldr r4, [r0, #-4]
        v = dec_mem(0xED9F7A04)  # vldr s14, [pc, #0x10]
        self.assertTrue(v["fp"])
        self.assertEqual(v["rn"], 15)

    @unittest.skipIf(capstone is None, "capstone not installed")
    def test_against_capstone(self):
        md = capstone.Cs(capstone.CS_ARCH_ARM, capstone.CS_MODE_ARM)
        rng = random.Random(1234)
        for _ in range(2000):
            insn = rng.randrange(0x200000, 0x400000, 4)
            tgt = insn + rng.randrange(-0x100000, 0x100000, 4)
            w = bl(insn, tgt)
            ins = next(md.disasm(w.to_bytes(4, "little"), insn))
            self.assertEqual(ins.mnemonic, "bl")
            self.assertEqual(int(ins.op_str.lstrip("#"), 16), tgt)
            slot = insn + 8 + rng.randrange(-4095, 4096)
            w = ldr_lit(rng.randrange(13), insn, slot)
            ins = next(md.disasm(w.to_bytes(4, "little"), insn))
            self.assertEqual(ins.mnemonic, "ldr")
            self.assertIn("pc", ins.op_str)
            self.assertEqual(dec_ldr_literal(w, insn)[1], slot)
            sd = rng.randrange(32)
            vs = insn + 8 + 4 * rng.randrange(-255, 256)
            w = vldr_lit(sd, insn, vs)
            ins = next(md.disasm(w.to_bytes(4, "little"), insn))
            self.assertEqual(ins.op_str.split(",")[0], "s%d" % sd)


if __name__ == "__main__":
    unittest.main()
