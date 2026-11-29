"""Synthetic fixtures for the factory, consts and CFF recovery tools."""
import unittest

import _paths  # noqa: F401
from armindex import Index, build_report
from cff_ref import Block, Command, ENEMY_KIND, Runner
from consts_map import recover_consts
from entity_factory import best_file, recover_factory
from machobuild import (BX_LR, PUSH_R4_R7_LR, POP_R4_R7_PC, Image, b, bl, ldr_lit, mov_imm)
from macho32 import MachO

SUB_R3_R1_1 = 0xE2413001
MOV_R6_R0 = 0xE1A06000
CMP_R3_2 = 0xE3530002
LDRLS_PC_TABLE_R3 = 0x979FF103
STR_R3_R0 = 0xE5803000
LDR_R3_R3 = 0xE5933000
STR_R1_SP0 = 0xE58D1000
STR_R2_SP4 = 0xE58D2004


def patch(im, va, word):
    im.code[(va - im.text_addr) // 4] = word


def emit_assert_func(im, path, line):
    """A function holding a printf-style assert: gives it a source file."""
    fmt = im.cstr("assert %s failed(%d) %s ")
    expr = im.cstr("ok")
    p = im.cstr(path)
    f = im.emit(PUSH_R4_R7_LR)
    i1 = im.emit(0); im.emit(mov_imm(2, line)); i3 = im.emit(0); i0 = im.emit(0); ic = im.emit(0)
    im.emit(POP_R4_R7_PC)
    s1, s3, s0 = im.emit(expr), im.emit(p), im.emit(fmt)
    patch(im, i1, ldr_lit(1, i1, s1)); patch(im, i3, ldr_lit(3, i3, s3)); patch(im, i0, ldr_lit(0, i0, s0))
    patch(im, ic, bl(ic, im.stub("_printf")))
    return f


def factory_image():
    im = Image()
    im.layout(code_words=512)
    shared = emit_assert_func(im, "/x/src/Game/GameObject.cpp", 1)
    own_a = emit_assert_func(im, "/x/src/Game/Door.cpp", 2)
    own_b = emit_assert_func(im, "/x/src/Game/Crate.cpp", 3)
    # Itanium layout: offset-to-top and typeinfo precede each address point
    im.data(0, 0); vt_a = im.data(shared, own_a)
    im.data(0, 0); vt_b = im.data(shared, own_b)
    im.data(0)
    alloc = im.emit(PUSH_R4_R7_LR, POP_R4_R7_PC)
    ctor_a = im.emit(PUSH_R4_R7_LR)
    i = im.emit(0); im.emit(STR_R3_R0, POP_R4_R7_PC); s = im.emit(vt_a); patch(im, i, ldr_lit(3, i, s))
    thunk_a = im.emit(0); patch(im, thunk_a, b(thunk_a, ctor_a))
    ctor_b = im.emit(PUSH_R4_R7_LR)
    i = im.emit(0); im.emit(STR_R3_R0, POP_R4_R7_PC); s = im.emit(vt_b); patch(im, i, ldr_lit(3, i, s))
    sw = im.emit(PUSH_R4_R7_LR, SUB_R3_R1_1, MOV_R6_R0, CMP_R3_2, LDRLS_PC_TABLE_R3)
    i_def = im.emit(0)
    table = [im.emit(0) for _ in range(3)]
    c0 = im.emit(0); i_c0a = im.emit(0); i_c0b = im.emit(0); i_c0e = im.emit(0)
    c1 = im.emit(mov_imm(0, 0x20)); i_c1a = im.emit(0); i_c1b = im.emit(0); i_c1e = im.emit(0)
    default = im.emit(POP_R4_R7_PC)
    end = im.emit(POP_R4_R7_PC)
    p_size = im.emit(0x5DC)
    patch(im, c0, ldr_lit(0, c0, p_size))
    patch(im, i_c0a, bl(i_c0a, alloc)); patch(im, i_c0b, bl(i_c0b, thunk_a)); patch(im, i_c0e, b(i_c0e, end))
    patch(im, i_c1a, bl(i_c1a, alloc)); patch(im, i_c1b, bl(i_c1b, ctor_b)); patch(im, i_c1e, b(i_c1e, end))
    patch(im, i_def, b(i_def, default))
    for t, c in zip(table, (c0, c1, default)):
        patch(im, t, c)
    return im, dict(sw=sw, ctor_a=ctor_a, ctor_b=ctor_b, vt_a=vt_a, vt_b=vt_b, alloc=alloc)


class FactoryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        im, cls.info = factory_image()
        cls.idx = Index(MachO(im.build()))
        cls.rows = build_report(cls.idx)["functions"]

    def test_bias_found_before_cmp(self):
        jt = self.idx.jump_tables(self.info["sw"], self.info["sw"] + 64)[0]
        self.assertEqual(jt["bias"], 1)

    def test_factory_rows(self):
        f = recover_factory(self.idx, self.rows, self.info["sw"])
        self.assertEqual(f["alloc"], self.info["alloc"])
        self.assertEqual(f["default_types"], [3])
        a, b_ = f["cases"]
        self.assertEqual((a["type"], a["size"], a["ctor"], a["vtable"]), (1, 0x5DC, self.info["ctor_a"], self.info["vt_a"]))
        self.assertEqual((b_["type"], b_["size"], b_["ctor"], b_["vtable"]), (2, 0x20, self.info["ctor_b"], self.info["vt_b"]))
        # the shared slot is excluded; the own slot names the class's file
        self.assertEqual(a["own_slots"], 1)
        self.assertEqual(best_file(a), "Door.cpp")
        self.assertEqual(best_file(b_), "Crate.cpp")


def consts_image():
    im = Image()
    name = im.cstr("GRUNT_RADIUS")
    slot = im.data(0x9100)  # pointer slot holding the global's address
    reg = im.emit(PUSH_R4_R7_LR, POP_R4_R7_PC)
    f = im.emit(PUSH_R4_R7_LR)
    i_name = im.emit(0); i_slot = im.emit(0)
    im.emit(LDR_R3_R3, mov_imm(1, 0), STR_R1_SP0)
    i_def = im.emit(0)
    im.emit(STR_R2_SP4, mov_imm(2, 7))
    i_call = im.emit(0)
    im.emit(POP_R4_R7_PC)
    p_name, p_slot, p_def = im.emit(name), im.emit(slot), im.emit(0x447A0000)
    patch(im, i_name, ldr_lit(3, i_name, p_name)); patch(im, i_slot, ldr_lit(3, i_slot, p_slot))
    patch(im, i_def, ldr_lit(2, i_def, p_def)); patch(im, i_call, bl(i_call, reg))
    return im, f, reg


class ConstsTests(unittest.TestCase):
    def test_registration_row(self):
        im, f, reg = consts_image()
        idx = Index(MachO(im.build()))
        rows = recover_consts(idx, f, reg)
        self.assertEqual(len(rows), 1)
        r = rows[0]
        self.assertEqual((r["name"], r["kind"], r["global"], r["a"], r["b"]), ("GRUNT_RADIUS", 7, 0x9100, 0, 0x447A0000))


def cmds(*ids):
    return [Command(i) for i in ids]


class CffSchedulerTests(unittest.TestCase):
    def test_blocks_start_at_their_time(self):
        r = Runner([Block(0, cmds(1)), Block(100, cmds(2))])
        r.update(0)
        self.assertEqual([t[1] for t in r.trace], [1])
        r.update(99)
        self.assertEqual(len(r.trace), 1)
        self.assertTrue(r.update(1))
        self.assertEqual([t[1:] for t in r.trace], [(1, 0), (2, 100)])

    def test_condition_freezes_clock_and_delays_later_blocks(self):
        state = {"dead": False}
        r = Runner([Block(0, cmds(12, 1)), Block(50, cmds(2))], condition=lambda c: state["dead"])
        for _ in range(10):
            r.update(30)
        self.assertEqual(r.clock, 0)  # frozen at the waiting block's time stamp
        self.assertEqual(r.trace, [])
        state["dead"] = True
        r.update(30)  # condition true: 1 runs this frame; block 50 is not due yet (clock 30)
        self.assertEqual([t[1] for t in r.trace], [1])
        r.update(20)
        self.assertEqual([t[1:] for t in r.trace], [(1, 30), (2, 50)])

    def test_several_commands_per_frame_and_latent_retry(self):
        calls = {"n": 0}

        def ex(cmd):
            if cmd.id == 8:
                calls["n"] += 1
                return 1 if calls["n"] >= 3 else 0
            return 1
        r = Runner([Block(0, cmds(1, 8, 2))], execute=ex)
        r.update(0)
        self.assertEqual([t[1] for t in r.trace], [1, 8])
        r.update(10); r.update(10)
        self.assertEqual([t[1] for t in r.trace], [1, 8, 8, 8, 2])

    def test_while_loops_until_enemy_dead(self):
        alive = {"frames": 3}

        def cond(cmd):
            alive["frames"] -= 1
            return alive["frames"] < 0
        r = Runner([Block(0, cmds(61, 1, 9))], condition=cond)
        done = [r.update(16) for _ in range(6)]
        self.assertEqual([t[1] for t in r.trace], [1, 1, 1])
        self.assertTrue(done[-1])
        self.assertEqual(r.loop, -1)

    def test_dead_owner_skips_commands(self):
        r = Runner([Block(0, cmds(1, 12, 2))], owner_dead=lambda: True, condition=lambda c: False)
        self.assertTrue(r.update(0))
        self.assertEqual(r.trace, [])

    def test_enemy_gated_commands(self):
        r = Runner([Block(0, cmds(6, 1))], owner_kind=ENEMY_KIND)
        self.assertTrue(r.update(0))
        r = Runner([Block(0, cmds(6, 1))], owner_kind=0x20001)
        self.assertFalse(r.update(0))
        r.update(100)
        self.assertEqual([t[1] for t in r.trace], [6, 6])

    def test_unknown_ids_complete(self):
        r = Runner([Block(0, cmds(13, 14, 40, 78, 2))])
        self.assertTrue(r.update(0))
        self.assertEqual([t[1] for t in r.trace], [2])


if __name__ == "__main__":
    unittest.main()
