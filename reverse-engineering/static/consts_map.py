"""Recover the consts.bin name -> global table registered by the game.

In NovaHD 1.0.6 the function at 0xcab0 registers every tunable parameter
with one call per name to a registration routine (0xc174):

    reg(this, wide(name), kind, &global, [sp]=a, [sp+4]=b, [sp+8]=c)

The name literal is copied into a wide string just before each call, the
global's address arrives through a __nl_symbol_ptr slot, and the three
stack words carry compiled-in values (for floats, b is the default).

This module walks the registering function linearly, keeps the constant
value of registers and of the outgoing stack slots, and reports one row per
call. It reads only addresses and literal values from the local binary.
"""
from __future__ import annotations

import struct

from armindex import Index, ror, dec_branch, dec_ldr_literal, dec_mem, dec_mov_imm, dec_mov_reg, writes_reg

REGISTER_FUNC = 0xCAB0
REGISTER_CALL = 0xC174


def _f32(v):
    return struct.unpack("<f", struct.pack("<I", v & 0xFFFFFFFF))[0]


def recover_consts(idx: Index, func: int = REGISTER_FUNC, callee: int = REGISTER_CALL):
    m = idx.m
    cstr = m.section("__cstring", "__TEXT")
    end = idx.func_end(func)
    regs: dict[int, tuple] = {}   # reg -> ("lit", value) | ("deref", addr) | ("imm", value)
    stack: dict[int, tuple] = {}
    name = None
    rows = []

    def is_str(v):
        return cstr is not None and cstr.addr <= v < cstr.addr + cstr.size

    for va in range(func, end, 4):
        w = idx.word_at(va)
        if w is None:
            break
        lit = dec_ldr_literal(w, va)
        if lit:
            rt, slot = lit
            v = m.u32(slot)
            regs[rt] = ("lit", v)
            if is_str(v):
                name = m.cstring_at(v)
            continue
        mv = dec_mov_imm(w)
        if mv and (w >> 28) == 0xE:
            regs[mv[0]] = ("imm", mv[1])
            continue
        mr = dec_mov_reg(w)
        if mr and (w >> 28) == 0xE:
            if mr[1] in regs:
                regs[mr[0]] = regs[mr[1]]
            else:
                regs.pop(mr[0], None)
            continue
        if (w & 0x0FE00000) == 0x02800000 and (w >> 28) == 0xE:  # ADD rd, rn, #imm
            rd, rn = (w >> 12) & 0xF, (w >> 16) & 0xF
            imm = ror(w & 0xFF, 2 * ((w >> 8) & 0xF))
            if rn in regs and regs[rn][0] == "deref":
                regs[rd] = ("deref", (regs[rn][1] + imm) & 0xFFFFFFFF)
            else:
                regs.pop(rd, None)
            continue
        mem = dec_mem(w)
        if mem and not mem["fp"] and mem["width"] == 4 and (w >> 28) == 0xE:
            if mem["op"] == "ld" and mem["rn"] in regs and regs[mem["rn"]][0] == "lit" and mem["off"] == 0:
                try:
                    regs[mem["rt"]] = ("deref", m.u32(regs[mem["rn"]][1]))
                except Exception:
                    regs.pop(mem["rt"], None)
                continue
            if mem["op"] == "st" and mem["rn"] == 13:
                stack[mem["off"]] = regs.get(mem["rt"])
                continue
        br = dec_branch(w, va)
        if br and br[0] == "bl":
            if br[1] == callee:
                kind = regs.get(2)
                glob = regs.get(3)
                rows.append({
                    "call": va, "name": name,
                    "kind": kind[1] if kind else None,
                    "global": glob[1] if glob and glob[0] == "deref" else None,
                    "a": (stack.get(0) or (None, None))[1],
                    "b": (stack.get(4) or (None, None))[1],
                    "c": (stack.get(8) or (None, None))[1],
                })
            for r in (0, 1, 2, 3, 12, 14):
                regs.pop(r, None)
            continue
        d = writes_reg(w)
        if d is not None:
            regs.pop(d, None)
    return rows


def describe(row):
    out = dict(row)
    for k in ("a", "b", "c"):
        v = row[k]
        if isinstance(v, int) and (v >> 23) & 0xFF not in (0, 0xFF) and v > 0x10000:
            out[k + "_f32"] = _f32(v)
    return out
