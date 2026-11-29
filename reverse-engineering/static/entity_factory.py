"""Recover a type -> class factory from a GCC A32 switch.

Level_LOAD.cpp in NovaHD 1.0.6 creates each level entity with

    switch (type - 1) {            // CMP; LDRLS PC,[PC,rX,LSL#2]; B default
    case k:  p = operator_new(SIZE);  Ctor(p, ...);  break;
    ...
    default: assert(0);            // printf("assert %s failed(%d) %s ")
    }

For every case this module reports the allocation size (the R0 value set
just before the first call), the constructor (second call; a constructor
that is a single B to the base-object constructor is followed), the
vtable the constructor installs (last literal that points at a run of
code pointers outside __text), the virtual slots that no other case's
vtable shares ("own" slots) and the source files those slots come from.
A file is known when the function holds an assert; otherwise it is given
as the pair of neighbouring attributed files ("A|B"), because the linker
keeps each object file contiguous: the class then lives in a file with no
assert placed between A and B.

Only addresses, sizes and file names derived from the local binary are
returned; no code is reproduced.
"""
from __future__ import annotations

import bisect
from collections import Counter
from pathlib import Path

from armindex import Index, dec_branch, dec_ldr_literal, dec_mov_imm, is_return

MAX_CASE_WORDS = 64
MAX_CTOR_WORDS = 512
MAX_VTABLE_SLOTS = 160


class FileMap:
    """Function start -> source file, using assert attribution and contiguity."""

    def __init__(self, rows):
        self.rows = sorted(((int(r["start"], 16), int(r["end"], 16), r) for r in rows), key=lambda x: x[0])
        self.starts = [s for s, _, _ in self.rows]
        self.attr = [(s, Path(r["files"][0]).name) for s, _, r in self.rows if len(r["files"]) == 1]
        self.attr_starts = [s for s, _ in self.attr]

    def row(self, va):
        i = bisect.bisect_right(self.starts, va) - 1
        if i >= 0 and self.rows[i][0] <= va < self.rows[i][1]:
            return self.rows[i]
        return None

    def file_of(self, va) -> str:
        r = self.row(va)
        if r is not None and r[2]["files"]:
            return Path(r[2]["files"][0]).name
        i = bisect.bisect_right(self.attr_starts, va) - 1
        prev = self.attr[i][1] if i >= 0 else "?"
        nxt = self.attr[i + 1][1] if i + 1 < len(self.attr) else "?"
        return prev if prev == nxt else "%s|%s" % (prev, nxt)

    def strings_of(self, va):
        r = self.row(va)
        return list(r[2]["strings"]) if r is not None else []


def _is_code(idx: Index, va: int) -> bool:
    return idx.base <= va < idx.base + 4 * len(idx.words)


def _u32(idx: Index, va: int):
    try:
        return idx.m.u32(va)
    except Exception:  # unmapped
        return None


def follow_thunk(idx: Index, va: int) -> int:
    w = idx.word_at(va)
    br = dec_branch(w or 0, va)
    if w is not None and (w >> 28) == 0xE and br and br[0] == "b":
        return br[1]
    return va


def case_calls(idx: Index, target: int):
    """(calls, r0 value before first call, exit branch target) for one case body."""
    calls, r0, exit_to = [], None, None
    for k in range(MAX_CASE_WORDS):
        va = target + 4 * k
        w = idx.word_at(va)
        if w is None:
            break
        if not calls:
            lit = dec_ldr_literal(w, va)
            if lit and lit[0] == 0:
                r0 = _u32(idx, lit[1])
            mv = dec_mov_imm(w)
            if mv and mv[0] == 0:
                r0 = mv[1]
        br = dec_branch(w, va)
        if br and br[0] in ("bl", "blx") and (w >> 28) == 0xE:
            calls.append(br[1])
            continue
        if br and br[0] == "b" and (w >> 28) == 0xE:
            exit_to = br[1]
            break
        if is_return(w):
            break
    return calls, r0, exit_to


def vtable_slots(idx: Index, vt: int):
    out = []
    for i in range(MAX_VTABLE_SLOTS):
        w = _u32(idx, vt + 4 * i)
        if w is None or not _is_code(idx, w):
            break
        out.append(w)
    return out


def installed_vtable(idx: Index, ctor: int):
    """Last literal in the constructor that points at >= 2 code pointers outside __text."""
    end = idx.func_end(ctor) if idx.func_of(ctor) == ctor else ctor + 4 * MAX_CTOR_WORDS
    end = min(end, ctor + 4 * MAX_CTOR_WORDS)
    found = None
    for va in range(ctor, end, 4):
        lit = dec_ldr_literal(idx.word_at(va) or 0, va)
        if not lit:
            continue
        v = _u32(idx, lit[1])
        if v is None or _is_code(idx, v):
            continue
        a, b = _u32(idx, v), _u32(idx, v + 4)
        if a is not None and b is not None and _is_code(idx, a) and _is_code(idx, b):
            found = v
    return found


def recover_factory(idx: Index, rows, switch_func: int):
    """Return dict(switch, bias, default, cases: [...]) for the switch inside switch_func."""
    tables = idx.jump_tables(switch_func, idx.func_end(switch_func))
    if not tables:
        raise ValueError("no jump table in function 0x%x" % switch_func)
    jt = max(tables, key=lambda t: len(t["cases"]))
    fm = FileMap(rows)
    raw = {}
    for k, target in jt["cases"].items():
        if target == jt["default"]:
            continue
        calls, r0, exit_to = case_calls(idx, target)
        raw[k] = (target, calls, r0, exit_to)
    # operator new = the most frequent first call
    firsts = Counter(c[1][0] for c in raw.values() if c[1])
    alloc = firsts.most_common(1)[0][0] if firsts else None
    entries = {}
    for k, (target, calls, r0, exit_to) in raw.items():
        e = {"type": k + jt["bias"], "case": k, "target": target, "calls": calls, "size": None,
             "ctor": None, "vtable": None, "slots": 0, "ctor_file": None, "own_files": []}
        if calls and calls[0] == alloc and len(calls) >= 2:
            e["size"] = r0
            ctor = follow_thunk(idx, calls[1])
            e["ctor"] = ctor
            e["ctor_file"] = fm.file_of(ctor)
            vt = installed_vtable(idx, ctor)
            if vt is not None:
                e["vtable"] = vt
                e["_slots"] = vtable_slots(idx, vt)
                e["slots"] = len(e["_slots"])
        entries[k] = e
    share = Counter(s for e in entries.values() for s in set(e.get("_slots", [])))
    for e in entries.values():
        own = [s for s in e.pop("_slots", []) if share[s] == 1]
        e["own_slots"] = len(own)
        e["own_files"] = Counter(fm.file_of(s) for s in own).most_common()
        strs = set()
        for f in ([e["ctor"]] if e["ctor"] else []) + own:
            strs.update(s for s in fm.strings_of(f) if s.endswith(".bdae") or ".bdae\"" in s)
        e["bdae"] = sorted(strs)
    return {"switch": jt["insn"], "bias": jt["bias"], "default": jt["default"], "alloc": alloc,
            "cases": [entries[k] for k in sorted(entries)],
            "default_types": [k + jt["bias"] for k, t in jt["cases"].items() if t == jt["default"]]}


def best_file(e) -> str | None:
    """Single source file when the evidence is unambiguous, else None."""
    if e["ctor_file"] and "|" not in e["ctor_file"]:
        return e["ctor_file"]
    known = [f for f, _ in e["own_files"] if "|" not in f and f not in ("GameObject.cpp", "IEnemy.cpp")]
    return known[0] if known else None
