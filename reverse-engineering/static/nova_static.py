#!/usr/bin/env python3
"""Static analysis CLI for the locally supplied N.O.V.A. executable.

Usage (run with python3 -I from the repository root; outputs go to local/):

  nova_static.py BIN summary
  nova_static.py BIN index   --out local/static/index.json
  nova_static.py BIN vtables [--grep REGEX]
  nova_static.py BIN files                         # source files -> functions
  nova_static.py BIN xref REGEX                    # functions referencing matching strings
  nova_static.py BIN disasm ADDR [--count N]       # annotated listing (needs capstone)
  nova_static.py BIN fields ADDR [--reg 0]         # this-relative field accesses
  nova_static.py BIN r2script --out local/static/names.r2
  nova_static.py BIN ghidra-names --out local/static/ghidra-symbols.txt  # ImportSymbolsScript.py
  nova_static.py BIN consts [--out F]                # consts.bin name -> list -> global (+ compiled values)
  nova_static.py BIN entities [--func 0x7b5bc] [--json] [--out F]  # switch type -> constructor/vtable/file

BIN is the Mach-O inside the IPA (Payload/NovaHD.app/NovaHD) or the IPA itself.
Nothing derived from the binary is written outside --out.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import zipfile
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from armindex import Index, build_report  # noqa: E402
from macho32 import MachO  # noqa: E402
from rtti import recover  # noqa: E402
from consts_map import describe, recover_consts  # noqa: E402
from entity_factory import best_file, recover_factory  # noqa: E402


def load_binary(path: Path) -> bytes:
    if path.suffix.lower() == ".ipa":
        with zipfile.ZipFile(path) as z:
            cands = [n for n in z.namelist() if re.match(r"Payload/[^/]+\.app/[^/.]+$", n)]
            if not cands:
                raise SystemExit("no executable found in IPA")
            return z.read(cands[0])
    return path.read_bytes()


class Session:
    def __init__(self, path: Path):
        self.m = MachO(load_binary(path))
        self.idx = Index(self.m)
        self._rtti = None
        self._report = None
        self.idx.add_starts([f for vt in self.rtti["vtables"].values() for f in vt["funcs"]])
        self.idx.add_starts(self.idx.objc_methods())

    @property
    def rtti(self):
        if self._rtti is None:
            self._rtti = recover(self.m)
        return self._rtti

    @property
    def report(self):
        if self._report is None:
            self._report = build_report(self.idx)
            self._merge_rtti(self._report)
        return self._report

    def _merge_rtti(self, rep):
        by_start = {int(r["start"], 16): r for r in rep["functions"]}
        for key, vt in self.rtti["vtables"].items():
            for i, f in enumerate(vt["funcs"]):
                r = by_start.get(f & ~1)
                if r is not None:
                    r.setdefault("vtable_slots", []).append("%s::vf%d" % (key, i))
        for r in rep["functions"]:
            if "vtable_slots" in r:
                r["vtable_slots"] = sorted(set(r["vtable_slots"]))

    def vtable_points(self) -> dict:
        if not hasattr(self, "_vtp"):
            self._vtp = {v["address_point"]: k for k, v in self.rtti["vtables"].items()}
        return self._vtp

    def label(self, va: int) -> str:
        r = self.func_row(va)
        if r is None:
            return "sub_%x" % va
        return best_name(r)

    def func_row(self, va: int):
        if not hasattr(self, "_rows"):
            self._rows = {int(r["start"], 16): r for r in self.report["functions"]}
        return self._rows.get(va)


def best_name(r) -> str:
    if r["names"]:
        n = r["names"][0]
        if r["files"] and "::" not in n and not n.startswith(("-[", "+[")):
            return "%s@%s" % (n, Path(r["files"][0]).stem)
        return n
    if r.get("vtable_slots"):
        return r["vtable_slots"][0]
    if r["files"]:
        return "%s_%s" % (Path(r["files"][0]).stem, r["start"][2:])
    if r.get("inferred_file"):
        return "%s~%s" % (Path(r["inferred_file"]).stem, r["start"][2:])
    return "sub_%s" % r["start"][2:]


def cmd_summary(s: Session, a):
    out = s.m.summary()
    out.update({"functions": len(s.idx.func_starts), "literal_loads": len(s.idx.ldr_lits),
                "calls": len(s.idx.calls), "thumb_calls": s.idx.thumb_calls, "import_stubs": len(s.idx.stubs),
                "asserts": len(s.idx.asserts()), "rtti_types": len(s.rtti["types"]),
                "vtables": len(s.rtti["vtables"])})
    print(json.dumps(out, indent=2))


def cmd_index(s: Session, a):
    rep = s.report
    rep["rtti"] = {"types": {"0x%x" % k: v for k, v in s.rtti["types"].items()},
                   "bases": s.rtti["bases"],
                   "vtables": {k: {**v, "vtable": "0x%x" % v["vtable"], "address_point": "0x%x" % v["address_point"],
                                   "funcs": ["0x%x" % f for f in v["funcs"]]} for k, v in s.rtti["vtables"].items()}}
    write(a.out, json.dumps(rep, indent=1))


def cmd_vtables(s: Session, a):
    rx = re.compile(a.grep) if a.grep else None
    for k, v in sorted(s.rtti["vtables"].items()):
        if rx and not rx.search(k):
            continue
        base = s.rtti["bases"].get(v["class"])
        print("%-60s vtable=0x%x slots=%d%s" % (k, v["vtable"], len(v["funcs"]), " : " + base if base else ""))
        if a.verbose:
            for i, f in enumerate(v["funcs"]):
                print("    vf%-3d 0x%x" % (i, f))


def cmd_files(s: Session, a):
    by = defaultdict(list)
    for r in s.report["functions"]:
        for f in r["files"]:
            by[f].append(r)
    for f in sorted(by):
        if a.grep and not re.search(a.grep, f):
            continue
        rows = by[f]
        print("%s  (%d)" % (f, len(rows)))
        for r in rows:
            lines = sorted({x["line"] for x in r["asserts"] if x.get("line") and x.get("file", "").endswith(f)})
            print("   %s-%s %s lines=%s" % (r["start"], r["end"], best_name(r), lines[:8]))


def cmd_xref(s: Session, a):
    rx = re.compile(a.regex)
    hits = defaultdict(set)
    for va, fn, sva, text in s.idx.string_refs():
        if rx.search(text):
            hits[(sva, text)].add((fn, va))
    for (sva, text), fns in sorted(hits.items()):
        print("0x%x %r" % (sva, text[:120]))
        for fn, va in sorted(fns, key=lambda x: (x[0] or 0, x[1])):
            print("    at 0x%x in %s (0x%x)" % (va, s.label(fn) if fn else "?", fn or 0))


def cmd_disasm(s: Session, a):
    try:
        import capstone
    except ImportError:
        raise SystemExit("pip install capstone")
    md = capstone.Cs(capstone.CS_ARCH_ARM, capstone.CS_MODE_ARM)
    start = int(a.addr, 0)
    end = start + 4 * a.count if a.count else s.idx.func_end(start)
    lits = {}
    for va, rt, slot, val in s.idx.ldr_lits:
        if start <= va < end:
            lits[va] = val
    calls = {va: t for va, t, _ in s.idx.calls if start <= va < end}
    flits = {va: (slot, wd) for va, slot, wd in s.idx.vldr_lits if start <= va < end}
    print("; %s" % s.label(start))
    va = start
    while va < end:
        w = s.idx.word_at(va)
        if w is None:
            break
        if va in s.idx.literal_slots:
            txt = s.m.cstring_at(w)
            print("%08x  .word 0x%08x%s" % (va, w, ("  ; %r" % txt[:80]) if txt else "  " + as_float(w)))
            va += 4
            continue
        ins = next(md.disasm(w.to_bytes(4, "little"), va), None)
        txt = "%s %s" % (ins.mnemonic, ins.op_str) if ins else ".word 0x%08x" % w
        note = ""
        if va in lits:
            v = lits[va]
            st = s.m.cstring_at(v)
            vt = s.vtable_points().get(v)
            note = "  ; =0x%x %s" % (v, ("vtable " + vt) if vt else (repr(st[:80]) if st else as_float(v)))
        if va in flits:
            slot, wd = flits[va]
            try:
                raw = s.m.read(slot, wd)
                import struct as _st
                val = _st.unpack("<f" if wd == 4 else "<d", raw)[0]
                note = "  ; =%r" % val
            except Exception:
                pass
        if va in calls:
            t = calls[va]
            note = "  ; -> %s" % (s.idx.stubs.get(t) or s.label(t))
        print("%08x  %-40s%s" % (va, txt, note))
        va += 4


def as_float(v: int) -> str:
    import struct
    f = struct.unpack("<f", struct.pack("<I", v))[0]
    return "(%gf)" % f if 1e-6 < abs(f) < 1e7 else ""


def cmd_fields(s: Session, a):
    start = int(a.addr, 0)
    acc = s.idx.mem_accesses(start, base_regs=tuple(int(x) for x in a.reg.split(",")))
    agg = defaultdict(lambda: {"ld": 0, "st": 0, "widths": set(), "fp": False, "signed": False})
    for x in acc:
        e = agg[x["off"]]
        e[x["op"]] += 1
        e["widths"].add(x["width"])
        e["fp"] |= x["fp"]
        e["signed"] |= x["signed"]
    print("; this-relative accesses in %s" % s.label(start))
    for off in sorted(agg):
        e = agg[off]
        kind = "float" if e["fp"] else ("s" if e["signed"] else "u") + "/".join(str(8 * w) for w in sorted(e["widths"]))
        print("  +0x%04x  %-8s ld=%d st=%d" % (off, kind, e["ld"], e["st"]))


def named_rows(s: Session):
    for r in s.report["functions"]:
        n = best_name(r)
        if not n.startswith("sub_"):
            yield int(r["start"], 16), n, r


def cmd_r2script(s: Session, a):
    lines = []
    for va, n, _ in named_rows(s):
        safe = "nova." + re.sub(r"[^A-Za-z0-9_.]", "_", n.replace("::", ".").replace("@", ".in."))[:180]
        lines.append("af @ 0x%x" % va)
        lines.append("afn %s @ 0x%x" % (safe, va))
    write(a.out, "\n".join(lines) + "\n")


def cmd_ghidra_names(s: Session, a):
    """Lines 'name address f' as read by Ghidra's bundled ImportSymbolsScript.py."""
    rows = []
    for va, n, r in named_rows(s):
        safe = re.sub(r"[^A-Za-z0-9_.:@~\[\]+-]", "_", n)[:200]
        rows.append("%s 0x%x f" % (safe, va))
    write(a.out, "\n".join(rows) + "\n")


LEVEL_LOAD_FACTORY = 0x7B5BC  # Level_LOAD.cpp, NovaHD 1.0.6


def cmd_entities(s: Session, a):
    f = recover_factory(s.idx, s.report["functions"], int(a.func, 0))
    if a.json:
        def hx(v):
            return "0x%x" % v if isinstance(v, int) else v
        cases = [dict(e, target=hx(e["target"]), ctor=hx(e["ctor"]), vtable=hx(e["vtable"]),
                      calls=[hx(c) for c in e["calls"]]) for e in f["cases"]]
        write(a.out, json.dumps(dict(f, switch=hx(f["switch"]), default=hx(f["default"]), alloc=hx(f["alloc"]),
                                     cases=cases), indent=1))
        return
    lines = ["# switch 0x%x  bias %d  default 0x%x  alloc %s" % (f["switch"], f["bias"], f["default"] or 0,
                                                               hex(f["alloc"]) if f["alloc"] else "-"),
             "# type size ctor vtable slots own file evidence"]
    for e in f["cases"]:
        ev = ", ".join("%s:%d" % kv for kv in e["own_files"][:3])
        lines.append("%4d %6s %9s %9s %4d %4d %-28s %s %s" % (
            e["type"], e["size"] if e["size"] is not None else "-", hex(e["ctor"]) if e["ctor"] else "-",
            hex(e["vtable"]) if e["vtable"] else "-", e["slots"], e["own_slots"],
            best_file(e) or e["ctor_file"] or "-", ev, " ".join(e["bdae"][:3])))
    lines.append("# default (assert) types: %s" % ",".join(map(str, f["default_types"])))
    write(a.out, "\n".join(lines) + "\n")


def cmd_consts(s: Session, a):
    rows = []
    for r in recover_consts(s.idx):
        d = describe(r)
        d["call"] = "0x%x" % r["call"]
        d["global"] = "0x%x" % r["global"] if r["global"] is not None else None
        rows.append(d)
    write(a.out, json.dumps(rows, indent=1))


def write(out, text):
    if not out:
        print(text)
        return
    p = Path(out)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text)
    print("wrote %s (%d bytes)" % (p, len(text)), file=sys.stderr)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("binary", type=Path)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("summary")
    p = sub.add_parser("index"); p.add_argument("--out")
    p = sub.add_parser("vtables"); p.add_argument("--grep"); p.add_argument("-v", "--verbose", action="store_true")
    p = sub.add_parser("files"); p.add_argument("--grep")
    p = sub.add_parser("xref"); p.add_argument("regex")
    p = sub.add_parser("disasm"); p.add_argument("addr"); p.add_argument("--count", type=int, default=0)
    p = sub.add_parser("fields"); p.add_argument("addr"); p.add_argument("--reg", default="0")
    p = sub.add_parser("r2script"); p.add_argument("--out")
    p = sub.add_parser("ghidra-names"); p.add_argument("--out")
    p = sub.add_parser("consts"); p.add_argument("--out")
    p = sub.add_parser("entities"); p.add_argument("--func", default=hex(LEVEL_LOAD_FACTORY))
    p.add_argument("--json", action="store_true"); p.add_argument("--out")
    a = ap.parse_args(argv)
    s = Session(a.binary)
    globals()["cmd_" + a.cmd.replace("-", "_")](s, a)


if __name__ == "__main__":
    main()
