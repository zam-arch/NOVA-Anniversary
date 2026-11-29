"""Builder of tiny synthetic 32-bit ARM Mach-O images for the static-analysis tests.

No game data: the code, strings and tables are made up here. Instruction
encodings come from the helpers below and are cross-checked with Capstone in
test_decoders when it is installed.
"""
from __future__ import annotations

import struct

TEXT_ADDR = 0x1000
DATA_ADDR = 0x8000


def ldr_lit(rt: int, insn: int, slot: int) -> int:
    off = slot - (insn + 8)
    u = 1 if off >= 0 else 0
    return 0xE51F0000 | (u << 23) | (rt << 12) | abs(off)


def vldr_lit(sd: int, insn: int, slot: int) -> int:
    off = slot - (insn + 8)
    u = 1 if off >= 0 else 0
    return 0xED1F0A00 | (u << 23) | ((sd & 1) << 22) | ((sd >> 1) << 12) | (abs(off) // 4)


def bl(insn: int, target: int) -> int:
    return 0xEB000000 | (((target - insn - 8) >> 2) & 0xFFFFFF)


def b(insn: int, target: int) -> int:
    return 0xEA000000 | (((target - insn - 8) >> 2) & 0xFFFFFF)


def mov_imm(rd: int, imm: int) -> int:
    assert 0 <= imm < 256
    return 0xE3A00000 | (rd << 12) | imm


PUSH_R4_R7_LR = 0xE92D4090
POP_R4_R7_PC = 0xE8BD8090
PUSH_R7_LR = 0xE92D4080
POP_R7_PC = 0xE8BD8080
BX_LR = 0xE12FFF1E
LDR_R1_R0_8 = 0xE5901008      # ldr r1, [r0, #8]
VLDR_S0_R0_16 = 0xED900A04    # vldr s0, [r0, #0x10]
STRH_R2_R0_6 = 0xE1C020B6     # strh r2, [r0, #6]
MOV_R4_R0 = 0xE1A04000        # mov r4, r0
LDRB_R3_R4_3 = 0xE5D43003     # ldrb r3, [r4, #3]
CMP_R3_2 = 0xE3530002
LDRLS_PC_TABLE_R3 = 0x979FF103  # ldrls pc, [pc, r3, lsl #2]


class Image:
    """Assembles __TEXT (__text, __cstring, __symbolstub1) and __DATA (__const)."""

    def __init__(self):
        self.code: list[int] = []
        self.strings = bytearray(b"\0")
        self.string_addr: dict[str, int] = {}
        self.data_words: list[int] = []
        self.imports = ["_printf", "___assert_rtn"]
        self.layout()

    def layout(self, code_words: int = 256):
        self.text_addr = TEXT_ADDR
        self.text_size = 4 * code_words
        self.cstring_addr = self.text_addr + self.text_size
        self.cstring_size = 1024
        self.stub_addr = self.cstring_addr + self.cstring_size
        self.stub_size = 4 * len(self.imports)

    def stub(self, name: str) -> int:
        return self.stub_addr + 4 * self.imports.index(name)

    def here(self) -> int:
        return self.text_addr + 4 * len(self.code)

    def emit(self, *words: int) -> int:
        va = self.here()
        self.code.extend(w & 0xFFFFFFFF for w in words)
        return va

    def cstr(self, s: str) -> int:
        if s not in self.string_addr:
            self.string_addr[s] = self.cstring_addr + len(self.strings)
            self.strings += s.encode() + b"\0"
        return self.string_addr[s]

    def data(self, *words: int) -> int:
        va = DATA_ADDR + 4 * len(self.data_words)
        self.data_words.extend(words)
        return va

    def build(self, encrypted: bool = False) -> bytes:
        assert len(self.code) * 4 <= self.text_size and len(self.strings) <= self.cstring_size
        text = struct.pack("<%dI" % len(self.code), *self.code).ljust(self.text_size, b"\0")
        cstr = bytes(self.strings).ljust(self.cstring_size, b"\0")
        stubs = b"\0" * self.stub_size
        dconst = struct.pack("<%dI" % len(self.data_words), *self.data_words) if self.data_words else b"\0" * 4
        # load commands
        nsect_text, nsect_data = 3, 1
        seg_text_size = 56 + 68 * nsect_text
        seg_data_size = 56 + 68 * nsect_data
        cmds_size = seg_text_size + seg_data_size + 24 + 80 + 20
        hdr = 28
        text_off = self.text_addr  # segment __TEXT maps file offset 0 to vm address 0
        seg_text_vm = 0
        seg_text_filesize = self.stub_addr + self.stub_size
        data_off = (seg_text_filesize + 0xFFF) & ~0xFFF
        sym_off = data_off + len(dconst)
        nsyms = len(self.imports)
        strtab = b"\0" + b"".join(n.encode() + b"\0" for n in self.imports)
        str_off = sym_off + 12 * nsyms
        ind_off = str_off + len(strtab)
        lc = bytearray()

        def section(sect, seg, addr, size, off, flags=0, r1=0, r2=0):
            return struct.pack("<16s16s9I", sect.encode(), seg.encode(), addr, size, off, 2, 0, 0, flags, r1, r2)

        lc += struct.pack("<2I16s8I", 1, seg_text_size, b"__TEXT", seg_text_vm, seg_text_filesize, 0,
                          seg_text_filesize, 5, 5, nsect_text, 0)
        lc += section("__text", "__TEXT", self.text_addr, self.text_size, text_off, 0x80000400)
        lc += section("__cstring", "__TEXT", self.cstring_addr, self.cstring_size, self.cstring_addr, 0x2)
        lc += section("__symbolstub1", "__TEXT", self.stub_addr, self.stub_size, self.stub_addr,
                      0x80000408, 0, 4)
        lc += struct.pack("<2I16s8I", 1, seg_data_size, b"__DATA", DATA_ADDR, 0x1000, data_off, len(dconst),
                          3, 3, nsect_data, 0)
        lc += section("__const", "__DATA", DATA_ADDR, len(dconst), data_off)
        lc += struct.pack("<6I", 2, 24, sym_off, nsyms, str_off, len(strtab))
        dys = [0] * 18
        dys[12], dys[13] = ind_off, nsyms
        lc += struct.pack("<2I18I", 0xB, 80, *dys)
        lc += struct.pack("<5I", 0x21, 20, self.text_addr, self.text_size, 1 if encrypted else 0)
        assert len(lc) == cmds_size
        head = struct.pack("<7I", 0xFEEDFACE, 12, 6, 2, 5, cmds_size, 0x85)
        out = bytearray(data_off + len(dconst))
        out[0:hdr] = head
        out[hdr:hdr + cmds_size] = lc
        out[self.text_addr:self.text_addr + len(text)] = text
        out[self.cstring_addr:self.cstring_addr + len(cstr)] = cstr
        out[self.stub_addr:self.stub_addr + len(stubs)] = stubs
        out[data_off:data_off + len(dconst)] = dconst
        syms = b""
        pos = 1
        for n in self.imports:
            syms += struct.pack("<IBBhI", pos, 0x01, 0, 0, 0)
            pos += len(n) + 1
        out += syms + strtab + struct.pack("<%dI" % nsyms, *range(nsyms))
        return bytes(out)


def sample_image():
    """Image with an assert call, a field-access method, a switch and RTTI."""
    im = Image()
    fmt = im.cstr("assert %s failed(%d) %s ")
    expr = im.cstr("pNode && \"missing node\"")
    path = im.cstr("/Users/dev/proj/src/Game/Entities/Door.cpp")
    name = im.cstr("N3irr5scene9CTestNodeE")
    # f1: printf-style assertion at line 42, literal pool after the return
    f1 = im.emit(PUSH_R4_R7_LR)
    i_expr = im.emit(0)
    im.emit(mov_imm(2, 42))
    i_file = im.emit(0)
    i_fmt = im.emit(0)
    i_call = im.emit(0)
    im.emit(POP_R4_R7_PC)
    p_expr = im.emit(expr)
    p_file = im.emit(path)
    p_fmt = im.emit(fmt)
    im.code[(i_expr - im.text_addr) // 4] = ldr_lit(1, i_expr, p_expr)
    im.code[(i_file - im.text_addr) // 4] = ldr_lit(3, i_file, p_file)
    im.code[(i_fmt - im.text_addr) // 4] = ldr_lit(0, i_fmt, p_fmt)
    im.code[(i_call - im.text_addr) // 4] = bl(i_call, im.stub("_printf"))
    # f2: this-relative accesses, then a call to f1, float literal
    f2 = im.emit(PUSH_R7_LR)
    im.emit(LDR_R1_R0_8, VLDR_S0_R0_16, STRH_R2_R0_6, MOV_R4_R0, LDRB_R3_R4_3)
    i_vl = im.emit(0)
    i_bl = im.emit(0)
    im.emit(POP_R7_PC)
    p_one = im.emit(0x3F800000)
    im.code[(i_vl - im.text_addr) // 4] = vldr_lit(2, i_vl, p_one)
    im.code[(i_bl - im.text_addr) // 4] = bl(i_bl, f1)
    # f3: three-way switch
    f3 = im.emit(PUSH_R7_LR, CMP_R3_2, LDRLS_PC_TABLE_R3)
    i_def = im.emit(0)
    table = [im.emit(0) for _ in range(3)]
    cases = [im.emit(mov_imm(0, k), POP_R7_PC) for k in range(3)]
    default = im.emit(mov_imm(0, 99), POP_R7_PC)
    im.code[(i_def - im.text_addr) // 4] = b(i_def, default)
    for t, c in zip(table, cases):
        im.code[(t - im.text_addr) // 4] = c
    # RTTI: typeinfo {vptr, name}; vtable {0, &typeinfo, f1, f2}
    ti = im.data(0, name)
    vt = im.data(0, ti, f1, f2)
    return im, {"f1": f1, "f2": f2, "f3": f3, "call": i_call, "cases": cases, "default": default,
                "typeinfo": ti, "vtable": vt, "path": path, "expr": expr}
