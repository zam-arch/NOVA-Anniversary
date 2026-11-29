"""Static index of a 32-bit ARM (A32) Mach-O executable.

Decodes the few instruction classes needed for cross references directly from
the instruction words (BL/BLX, literal LDR, MOV immediate, PUSH/POP, LDR/STR
with immediate offset, VFP loads/stores). The decoders are checked against
Capstone in the tests on synthetic words and, when the local binary exists,
on the real executable.

Results are derived facts (addresses, offsets, string identifiers). They are
written to local/ and are not meant to be committed.
"""
from __future__ import annotations

import bisect
import re
import struct
from collections import defaultdict

from macho32 import MachO

PC, LR, SP = 15, 14, 13


def sext(v: int, bits: int) -> int:
    m = 1 << (bits - 1)
    return (v ^ m) - m


def ror(v: int, r: int) -> int:
    r &= 31
    return ((v >> r) | (v << (32 - r))) & 0xFFFFFFFF


# ----------------------------------------------------------------- decoders
def dec_branch(w: int, pc: int):
    """('bl'|'b'|'blx', target, thumb) or None. pc = address of the instruction."""
    cond = w >> 28
    if cond == 0xF:
        if (w & 0x0E000000) == 0x0A000000:  # BLX imm -> Thumb
            h = (w >> 24) & 1
            return ("blx", (pc + 8 + (sext(w & 0xFFFFFF, 24) << 2) + (h << 1)) & 0xFFFFFFFF, True)
        return None
    if (w & 0x0E000000) == 0x0A000000:
        kind = "bl" if w & 0x01000000 else "b"
        return (kind, (pc + 8 + (sext(w & 0xFFFFFF, 24) << 2)) & 0xFFFFFFFF, False)
    return None


def dec_ldr_literal(w: int, pc: int):
    """LDR Rt, [PC, #+/-imm12] -> (Rt, literal address) or None."""
    if (w >> 28) == 0xF or (w & 0x0F7F0000) != 0x051F0000:
        return None
    imm = w & 0xFFF
    addr = pc + 8 + (imm if w & 0x00800000 else -imm)
    return ((w >> 12) & 0xF, addr & 0xFFFFFFFF)


def dec_mov_imm(w: int):
    """MOV/MVN Rd, #imm (no flag requirement) -> (Rd, value) or None."""
    if (w >> 28) == 0xF:
        return None
    op = w & 0x0FE00000
    if op not in (0x03A00000, 0x03E00000):
        return None
    if (w >> 16) & 0xF:
        return None
    val = ror(w & 0xFF, 2 * ((w >> 8) & 0xF))
    if op == 0x03E00000:
        val = (~val) & 0xFFFFFFFF
    return ((w >> 12) & 0xF, val)


def dec_mov_reg(w: int):
    """MOV Rd, Rm (plain, no shift) -> (Rd, Rm) or None."""
    if (w >> 28) == 0xF or (w & 0x0FEF0FF0) != 0x01A00000:
        return None
    return ((w >> 12) & 0xF, w & 0xF)


def dec_push(w: int):
    """STMDB SP!, {list} -> register mask or None."""
    if (w >> 28) == 0xF:
        return None
    if (w & 0x0FFF0000) == 0x092D0000:
        return w & 0xFFFF
    if (w & 0x0FFF0FFF) == 0x052D0004:  # STR Rt, [SP, #-4]!
        return 1 << ((w >> 12) & 0xF)
    return None


def is_return(w: int) -> bool:
    if (w >> 28) != 0xE:
        return False
    if (w & 0x0FFFFFFF) == 0x012FFF1E:  # BX LR
        return True
    if (w & 0x0FFF0000) == 0x08BD0000 and w & 0x8000:  # POP {...,pc}
        return True
    if (w & 0x0FFFFFFF) == 0x049DF004:  # LDR PC, [SP], #4
        return True
    return False


def dec_mem(w: int):
    """Immediate-offset load/store without writeback.

    Returns dict(op, rt, rn, off, width, signed, fp) or None. width in bytes.
    """
    cond = w >> 28
    if cond == 0xF:
        return None
    # LDR/STR/LDRB/STRB immediate, P=1 W=0
    if (w & 0x0E000000) == 0x04000000 and (w & 0x01200000) == 0x01000000:
        imm = w & 0xFFF
        off = imm if w & 0x00800000 else -imm
        return {"op": "ld" if w & 0x00100000 else "st", "rt": (w >> 12) & 0xF, "rn": (w >> 16) & 0xF,
                "off": off, "width": 1 if w & 0x00400000 else 4, "signed": False, "fp": False}
    # Halfword / signed / doubleword immediate, P=1 W=0 I=1
    if (w & 0x0E000090) == 0x00000090 and (w & 0x01600000) == 0x01400000:
        sh = (w >> 5) & 3
        if sh == 0:
            return None
        imm = ((w >> 4) & 0xF0) | (w & 0xF)
        off = imm if w & 0x00800000 else -imm
        load = bool(w & 0x00100000)
        if sh == 1:
            width, signed, op = 2, False, "ld" if load else "st"
        elif sh == 2:
            width, signed, op = (1, True, "ld") if load else (8, False, "ld")
        else:
            width, signed, op = (2, True, "ld") if load else (8, False, "st")
        return {"op": op, "rt": (w >> 12) & 0xF, "rn": (w >> 16) & 0xF, "off": off,
                "width": width, "signed": signed, "fp": False}
    # VFP single/double FLDS/FSTS/FLDD/FSTD (VLDR/VSTR)
    if (w & 0x0F200E00) == 0x0D000A00:
        imm = (w & 0xFF) * 4
        off = imm if w & 0x00800000 else -imm
        dbl = (w & 0x100) != 0
        return {"op": "ld" if w & 0x00100000 else "st", "rt": -1, "rn": (w >> 16) & 0xF, "off": off,
                "width": 8 if dbl else 4, "signed": False, "fp": True}
    return None


def writes_reg(w: int) -> int | None:
    """Best-effort destination register of a data-processing or load instruction."""
    if (w >> 28) == 0xF:
        return None
    if (w & 0x0C000000) == 0x00000000:  # data processing
        opc = (w >> 21) & 0xF
        if 8 <= opc <= 11:  # TST TEQ CMP CMN
            return None
        if (w & 0x0E000090) == 0x00000090:  # multiply / extra load-store space
            if (w & 0x0FC000F0) == 0x00000090:
                return (w >> 16) & 0xF
            if w & 0x00100000:
                return (w >> 12) & 0xF
            return None
        return (w >> 12) & 0xF
    if (w & 0x0C000000) == 0x04000000 and w & 0x00100000:
        return (w >> 12) & 0xF
    return None


# ------------------------------------------------------------------ indexer
class Index:
    def __init__(self, macho: MachO):
        self.m = macho
        text = macho.section("__text", "__TEXT")
        if text is None:
            raise ValueError("no __TEXT,__text")
        if macho.encrypted:
            raise ValueError("executable is FairPlay encrypted (cryptid=1); a decrypted copy is required")
        self.text = text
        raw = macho.read(text.addr, text.size)
        self.words = struct.unpack("<%dI" % (len(raw) // 4), raw[: len(raw) // 4 * 4])
        self.base = text.addr
        self.stubs = macho.import_stubs()
        self.symbols = macho.defined_functions()
        self._scan()

    def addr(self, i: int) -> int:
        return self.base + 4 * i

    def word_at(self, va: int) -> int | None:
        i = (va - self.base) >> 2
        if 0 <= i < len(self.words) and not (va - self.base) & 3:
            return self.words[i]
        return None

    def _scan(self) -> None:
        words, base = self.words, self.base
        n = len(words)
        lo, hi = base, base + 4 * n
        literal_slots = set()
        self.ldr_lits = []  # (insn_va, rt, slot_va, value)
        for i, w in enumerate(words):
            r = dec_ldr_literal(w, base + 4 * i)
            if r is None:
                continue
            rt, slot = r
            literal_slots.add(slot)
            val = self.word_at(slot)
            if val is None:
                try:
                    val = self.m.u32(slot)
                except Exception:
                    continue
            self.ldr_lits.append((base + 4 * i, rt, slot, val))
        # VFP literal loads: VLDR sN/dN, [PC, #+/-imm8*4] (pc reads as insn + 8)
        self.vldr_lits = []  # (insn_va, slot_va, width)
        for i, w in enumerate(words):
            if (w >> 28) != 0xF and (w & 0x0F3F0E00) == 0x0D1F0A00:
                imm = (w & 0xFF) * 4
                va = base + 4 * i
                slot = (va + 8 + (imm if w & 0x00800000 else -imm)) & 0xFFFFFFFF
                width = 8 if w & 0x100 else 4
                self.vldr_lits.append((va, slot, width))
                literal_slots.add(slot)
                if width == 8:
                    literal_slots.add(slot + 4)
        self.literal_slots = literal_slots
        self.vldr_lits = [x for x in self.vldr_lits if x[0] not in literal_slots]
        # Literal loads decoded from words that are themselves literal data are noise.
        self.ldr_lits = [x for x in self.ldr_lits if x[0] not in literal_slots]

        starts = set(self.symbols)
        self.calls = []  # (insn_va, target, kind)
        thumb_calls = 0
        prev_term = True
        for i, w in enumerate(words):
            va = base + 4 * i
            if va in literal_slots:
                prev_term = True
                continue
            b = dec_branch(w, va)
            if b:
                kind, tgt, thumb = b
                if thumb:
                    thumb_calls += 1
                if kind in ("bl", "blx"):
                    self.calls.append((va, tgt, kind))
                    if lo <= tgt < hi and not thumb and tgt not in literal_slots:
                        starts.add(tgt)
            mask = dec_push(w)
            if mask is not None and mask & (1 << LR) and prev_term:
                starts.add(va)
            prev_term = is_return(w) or (b is not None and b[0] == "b" and (w >> 28) == 0xE)
        self.thumb_calls = thumb_calls
        self.func_starts = sorted(s for s in starts if lo <= s < hi)

    def add_starts(self, addrs) -> None:
        """Add externally known function entries (vtable slots, ObjC IMPs)."""
        lo, hi = self.base, self.base + 4 * len(self.words)
        extra = {a & ~1 for a in addrs if lo <= (a & ~1) < hi and not a & 1 and (a & ~1) not in self.literal_slots}
        self.func_starts = sorted(set(self.func_starts) | extra)

    # ------------------------------------------------------------- queries
    def func_of(self, va: int) -> int | None:
        k = bisect.bisect_right(self.func_starts, va) - 1
        return self.func_starts[k] if k >= 0 else None

    def func_end(self, start: int) -> int:
        k = bisect.bisect_right(self.func_starts, start)
        return self.func_starts[k] if k < len(self.func_starts) else self.base + 4 * len(self.words)

    def string_refs(self):
        """(insn_va, function, string_va, text) for every literal pointing at a string."""
        cache = {}
        for va, _rt, _slot, val in self.ldr_lits:
            if val not in cache:
                cache[val] = self.m.cstring_at(val)
            s = cache[val]
            if s is not None:
                yield va, self.func_of(va), val, s

    def call_args(self, call_va: int, window: int = 24) -> dict[int, int]:
        """Constant values of r0-r3 at a call site, from the preceding straight-line code."""
        known: dict[int, int] = {}
        done = set()
        start = self.func_of(call_va) or self.base
        va = call_va - 4
        steps = 0
        while va >= start and steps < window and len(done) < 4:
            w = self.word_at(va)
            steps += 1
            if w is None or va in self.literal_slots:
                va -= 4
                continue
            b = dec_branch(w, va)
            if b and b[0] in ("bl", "blx"):
                break  # earlier call clobbers r0-r3
            rd = None
            lit = dec_ldr_literal(w, va)
            if lit:
                rd = lit[0]
                if rd < 4 and rd not in done:
                    val = self.word_at(lit[1])
                    if val is None:
                        try:
                            val = self.m.u32(lit[1])
                        except Exception:
                            val = None
                    if val is not None:
                        known[rd] = val
                    done.add(rd)
            else:
                mv = dec_mov_imm(w)
                if mv:
                    rd = mv[0]
                    if rd < 4 and rd not in done:
                        known[rd] = mv[1]
                        done.add(rd)
                else:
                    rd = writes_reg(w)
                    if rd is not None and rd < 4:
                        done.add(rd)
            va -= 4
        return known

    def calls_to(self, name: str):
        stubs = {a for a, n in self.stubs.items() if n == name}
        return [c for c in self.calls if c[1] in stubs]

    ASSERT_FORMAT = "assert %s failed(%d) %s "

    def asserts(self):
        """Decoded assertion sites.

        Two shapes exist in the game: libc __assert_rtn(func, file, line, expr)
        and the engine macro printf("assert %s failed(%d) %s ", expr, line, file).
        """
        out = []
        layouts = (("___assert_rtn", None, ((0, "func"), (1, "file"), (3, "expr")), 2),
                   ("_printf", self.ASSERT_FORMAT, ((1, "expr"), (3, "file")), 2))
        for stub, fmt, regs, line_reg in layouts:
            for va, _tgt, _k in self.calls_to(stub):
                a = self.call_args(va)
                if fmt is not None and (0 not in a or self.m.cstring_at(a[0]) != fmt):
                    continue
                rec = {"call": va, "function": self.func_of(va), "kind": stub.strip("_")}
                for reg, key in regs:
                    if reg in a:
                        rec[key] = self.m.cstring_at(a[reg])
                if line_reg in a and a[line_reg] < 100000:
                    rec["line"] = a[line_reg]
                out.append(rec)
        return out

    def jump_tables(self, start: int | None = None, end: int | None = None):
        """GCC A32 switch tables: CMP rX,#N ; LDRLS PC,[PC,rX,LSL #2] ; B default ; .word x N+1.

        Returns list of dict(insn, reg, bias, cases: {index: target}, default).
        The case index is the register value; callers add any SUB bias seen
        before the CMP themselves (reported in 'bias' when it is a SUB #imm).
        """
        out = []
        lo = start or self.base
        hi = end or self.base + 4 * len(self.words)
        for va in range(lo, hi, 4):
            w = self.word_at(va)
            if w is None or (w & 0xFFFFFFF0) != 0x979FF100 and (w & 0x0FFFFFF0) != 0x079FF100:
                continue
            if (w >> 28) != 0x9:  # LS condition
                continue
            reg = w & 0xF
            cmpw = self.word_at(va - 4)
            if cmpw is None or (cmpw & 0x0FF0F000) != 0x03500000 or ((cmpw >> 16) & 0xF) != reg:
                continue
            n = ror(cmpw & 0xFF, 2 * ((cmpw >> 8) & 0xF)) + 1
            bias = 0
            # look back (up to 4 instructions before the CMP) for SUB reg, rN, #imm;
            # stop at any other instruction that writes reg
            for back in range(8, 28, 4):
                subw = self.word_at(va - back)
                if subw is None:
                    break
                if (subw & 0x0FE00000) == 0x02400000 and ((subw >> 12) & 0xF) == reg:
                    bias = ror(subw & 0xFF, 2 * ((subw >> 8) & 0xF))
                    break
                if writes_reg(subw) == reg or dec_branch(subw, va - back) or is_return(subw):
                    break
            table = va + 8
            br = dec_branch(self.word_at(va + 4) or 0, va + 4)
            default = br[1] if br and br[0] == "b" else None
            cases = {}
            for k in range(n):
                t = self.word_at(table + 4 * k)
                if t is None:
                    break
                cases[k] = t
                self.literal_slots.add(table + 4 * k)
            out.append({"insn": va, "reg": reg, "bias": bias, "cases": cases, "default": default})
        return out

    def objc_methods(self) -> dict[int, str]:
        """IMP -> '-[Class sel]' from ObjC2 class_ro_t method lists (best effort)."""
        m = self.m
        out = {}
        classlist = m.section("__objc_classlist")
        if not classlist:
            return out
        for k in range(classlist.size // 4):
            try:
                cls = m.u32(classlist.addr + 4 * k)
                for meta, sign in ((False, "-"), (True, "+")):
                    c = m.u32(cls) if meta else cls
                    ro = m.u32(c + 16) & ~3
                    name = m.cstring_at(m.u32(ro + 16)) or "?"
                    ml = m.u32(ro + 20)
                    if not ml:
                        continue
                    entsize, count = struct.unpack("<2I", m.read(ml, 8))
                    entsize &= ~3
                    for j in range(count):
                        sel, _types, imp = struct.unpack("<3I", m.read(ml + 8 + j * entsize, 12))
                        out[imp & ~1] = "%s[%s %s]" % (sign, name, m.cstring_at(sel) or "?")
            except Exception:
                continue
        return out

    def mem_accesses(self, start: int, end: int | None = None, base_regs=(0,)):
        """Field accesses relative to registers holding the first argument (this).

        Linear alias tracking: the alias set starts as base_regs, grows on
        MOV rd, rm with rm in the set, shrinks when an alias is overwritten.
        Returns list of dict(va, op, off, width, signed, fp).
        """
        end = end or self.func_end(start)
        alias = set(base_regs)
        out = []
        va = start
        while va < end and alias:
            w = self.word_at(va)
            if w is None:
                break
            if va in self.literal_slots:
                va += 4
                continue
            mem = dec_mem(w)
            if mem and mem["rn"] in alias:
                out.append({"va": va, "op": mem["op"], "off": mem["off"], "width": mem["width"],
                            "signed": mem["signed"], "fp": mem["fp"]})
            mv = dec_mov_reg(w)
            if mv and mv[1] in alias:
                alias.add(mv[0])
            else:
                rd = mem["rt"] if (mem and mem["op"] == "ld" and not mem["fp"]) else writes_reg(w)
                if rd is not None and rd in alias and not (mv and mv[1] in alias):
                    alias.discard(rd)
            b = dec_branch(w, va)
            if b and b[0] in ("bl", "blx"):
                for r in (0, 1, 2, 3, 12):
                    alias.discard(r)
            va += 4
        return out


# ---------------------------------------------------------------- reporting
SRC_RE = re.compile(r"/src/(.+\.(?:cpp|c|h|mm|m))$")


def norm_src(path: str) -> str:
    """Collapse '../' segments and case variants ('IO' vs 'Io') of a source path."""
    parts = []
    for p in path.split("/"):
        if p == "..":
            if parts:
                parts.pop()
        elif p and p != ".":
            parts.append(p)
    out = "/".join(parts)
    for a, b in (("Io/", "IO/"), ("Lib2d/", "Lib2D/")):
        if out.startswith(a):
            out = b + out[len(a):]
    return out


def build_report(idx: Index) -> dict:
    """Function map keyed by start address with names, source files and strings."""
    objc = idx.objc_methods()
    funcs: dict[int, dict] = {}

    def f(start):
        if start not in funcs:
            funcs[start] = {"start": start, "end": idx.func_end(start), "names": set(), "files": set(),
                            "strings": set(), "asserts": [], "imports": set(), "headers": set()}
        return funcs[start]

    for start in idx.func_starts:
        f(start)
    for a, n in idx.symbols.items():
        f(a)["names"].add(n)
    for a, n in objc.items():
        if a in funcs:
            funcs[a]["names"].add(n)
    for rec in idx.asserts():
        if rec["function"] is None:
            continue
        e = f(rec["function"])
        if rec.get("func"):
            e["names"].add(rec["func"])
        if rec.get("file"):
            mm = SRC_RE.search(rec["file"])
            path = norm_src(mm.group(1) if mm else rec["file"])
            (e["headers"] if path.endswith(".h") else e["files"]).add(path)
        e["asserts"].append({k: rec.get(k) for k in ("line", "expr", "func")})
    for _va, fn, _sva, s in idx.string_refs():
        if fn is not None:
            e = f(fn)
            mm = SRC_RE.search(s)
            if mm:
                path = norm_src(mm.group(1))
                (e["headers"] if path.endswith(".h") else e["files"]).add(path)
            elif len(e["strings"]) < 64:
                e["strings"].add(s)
    for va, tgt, _k in idx.calls:
        name = idx.stubs.get(tgt)
        fn = idx.func_of(va)
        if name and fn is not None:
            f(fn)["imports"].add(name)
    callees = defaultdict(set)
    for va, tgt, _k in idx.calls:
        fn = idx.func_of(va)
        if fn is not None and tgt in funcs:
            callees[fn].add(tgt)
    rows = []
    for start in sorted(funcs):
        e = funcs[start]
        rows.append({
            "start": "0x%x" % start, "end": "0x%x" % e["end"],
            "names": sorted(e["names"]), "files": sorted(e["files"]), "headers": sorted(e["headers"]),
            "asserts": sorted(e["asserts"], key=lambda r: (r["line"] or 0)),
            "strings": sorted(e["strings"]), "imports": sorted(e["imports"]),
            "callees": ["0x%x" % c for c in sorted(callees[start])],
        })
    infer_files(rows)
    return {"binary": idx.m.summary(), "thumb_calls": idx.thumb_calls,
            "functions": rows, "function_count": len(rows)}


def infer_files(rows) -> None:
    """Object-file contiguity: a function lying between two functions that are
    both attributed to the same single source file (and nothing else in
    between) is marked inferred_file. The linker keeps each object's text
    contiguous, so this is a strong but not certain hint."""
    attributed = [(i, r["files"][0]) for i, r in enumerate(rows) if len(r["files"]) == 1]
    for (i, fa), (j, fb) in zip(attributed, attributed[1:]):
        if fa != fb or j - i < 2:
            continue
        for k in range(i + 1, j):
            if not rows[k]["files"]:
                rows[k]["inferred_file"] = fa
