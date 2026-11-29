"""Itanium C++ ABI RTTI and vtable recovery for a 32-bit Mach-O image.

typeinfo object: { vptr, const char *name, [base typeinfo...] }
vtable:          { ptrdiff_t offset_to_top, typeinfo *, vfunc0, vfunc1, ... }

Type names are mangled without the _ZTS prefix ("N3irr5scene10ISceneNodeE",
"13CSceneManager"). Demangling is done here for the subset the game uses
(nested names and plain identifiers) to avoid depending on c++filt.
"""
from __future__ import annotations

import re
import struct

from macho32 import MachO

_NAME_RE = re.compile(rb"^(?:N(?:\d+[A-Za-z_][A-Za-z0-9_]*)+E|\d+[A-Za-z_][A-Za-z0-9_]*)$")


def demangle_type(s: str) -> str | None:
    """Demangle an Itanium type name of the form N..E or <len><id>."""
    nested = s.startswith("N") and s.endswith("E")
    body = s[1:-1] if nested else s
    parts, i = [], 0
    while i < len(body):
        m = re.match(r"\d+", body[i:])
        if not m:
            return None
        n = int(m.group())
        i += len(m.group())
        if n <= 0 or i + n > len(body):
            return None
        parts.append(body[i:i + n])
        i += n
    if not parts or (not nested and len(parts) != 1):
        return None
    return "::".join(parts)


def _data_words(m: MachO):
    """(va, word) for every aligned word of the data-like sections."""
    for s in m.sections:
        if s.segname != "__DATA" or s.sectname in ("__bss", "__common"):
            continue
        if s.offset == 0:
            continue
        raw = m.data[s.offset:s.offset + s.size]
        base = s.addr
        start = (-base) & 3
        for k in range(start, len(raw) - 3, 4):
            yield base + k, struct.unpack_from("<I", raw, k)[0]


def recover(m: MachO) -> dict:
    """Return {'types': {typeinfo_va: name}, 'vtables': {name: {...}}}."""
    text = m.section("__text", "__TEXT")
    words = dict(_data_words(m))
    # candidate type-name strings referenced from data
    names: dict[int, str] = {}
    for va, w in words.items():
        if w in names:
            continue
        s = m.cstring_at(w, 256)
        if s and _NAME_RE.match(s.encode()):
            d = demangle_type(s)
            if d:
                names[w] = d
    types: dict[int, str] = {}
    for va, w in words.items():
        if w in names:
            types[va - 4] = names[w]  # name pointer is the second word of typeinfo
    vtables: dict[str, dict] = {}
    for va, w in sorted(words.items()):
        if w not in types:
            continue
        top = words.get(va - 4)
        if top is None:
            continue
        top_s = top - (1 << 32) if top & 0x80000000 else top
        if not -0x10000 <= top_s <= 0 or top_s % 4:
            continue
        funcs = []
        p = va + 4
        while p in words:
            f = words[p]
            if not (text.contains(f & ~1)):
                break
            funcs.append(f)
            p += 4
        if not funcs:
            continue
        name = types[w]
        key = name if top_s == 0 else "%s@%d" % (name, -top_s)
        if key in vtables and len(vtables[key]["funcs"]) >= len(funcs):
            continue
        vtables[key] = {"class": name, "offset_to_top": top_s, "vtable": va - 4,
                        "address_point": va + 4, "funcs": funcs}
    bases = {}
    for ti, name in types.items():
        b = words.get(ti + 8)
        if b in types:
            bases[name] = types[b]
    return {"types": types, "vtables": vtables, "bases": bases}
