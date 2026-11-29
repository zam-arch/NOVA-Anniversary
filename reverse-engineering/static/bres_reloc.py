"""BRES container header and pointer-relocation table, as implemented by the
engine loader (A32 routine at 0x2c19ac / 0x2c1af4 of NovaHD 1.0.6).

Layout confirmed in the executable and checked on all 1271 .bdae files of the
local IPA (see tests/static/test_local_binary.py):

  +0x00 char[4]  "BRES"
  +0x04 u16      0xfffe (constant in every file)
  +0x06 u16      flags; the loader sets bit 0x8000 after relocating
  +0x08 u32      offset of the relocation table (0x20 in every file)
  +0x0c u32      total file size
  +0x10 u32      number of relocation entries N
  +0x14 u32      offset of the relocation table (0x20); slot itself relocated
  +0x18 u32      offset of the string pool (u32 length + bytes + NUL)
  +0x1c u32      offset of the root structure
  +0x20 u32[N]   offsets of every pointer slot in the file

Entry 0 is the slot +0x14 (the table pointer): the loader converts it but does
not dereference it again. Entries 1..N-1 are offsets of u32 fields holding a
file offset that the loader turns into base + offset. Therefore the table is a
complete, authoritative map of which fields of every BDAE structure are
pointers; every other word is a scalar.

When the loader keeps the table in a separate buffer it removes it from the
data: targets at or after (table offset + 4N) shift down by 4N. relocate()
implements the in-place variant, which yields the same logical layout.
"""
from __future__ import annotations

import struct
from dataclasses import dataclass

MAGIC = b"BRES"
RELOCATED = 0x8000


class BresError(ValueError):
    pass


@dataclass
class BresHeader:
    version: int
    flags: int
    table_offset: int
    size: int
    count: int
    table_ptr: int
    strings: int
    root: int


def header(buf: bytes) -> BresHeader:
    if len(buf) < 0x20 or buf[:4] != MAGIC:
        raise BresError("not a BRES file")
    _, ver, flags, toff, size, count, tptr, strings, root = struct.unpack_from("<4sHH6I", buf, 0)
    if size != len(buf):
        raise BresError("size field %d != file size %d" % (size, len(buf)))
    if toff + 4 * count > len(buf):
        raise BresError("relocation table exceeds file")
    return BresHeader(ver, flags, toff, size, count, tptr, strings, root)


def pointer_slots(buf: bytes) -> list[int]:
    """Offsets of every pointer field, in table order (entry 0 included)."""
    h = header(buf)
    slots = list(struct.unpack_from("<%dI" % h.count, buf, h.table_offset))
    for s in slots:
        if s % 4 or s + 4 > len(buf):
            raise BresError("relocation entry 0x%x out of bounds" % s)
    return slots


def check(buf: bytes) -> dict:
    """Validate the relocation table; returns statistics. Raises on violation."""
    h = header(buf)
    slots = pointer_slots(buf)
    if h.count and slots[0] != 0x14:
        raise BresError("entry 0 is 0x%x, expected 0x14 (table pointer)" % slots[0])
    if len(set(slots)) != len(slots):
        raise BresError("duplicate relocation entries")
    targets = []
    for s in slots[1:]:
        v = struct.unpack_from("<I", buf, s)[0]
        if v >= len(buf):
            raise BresError("pointer at 0x%x -> 0x%x outside file" % (s, v))
        targets.append(v)
    return {"pointers": len(slots) - 1, "table_offset": h.table_offset, "strings": h.strings,
            "root": h.root, "root_is_pointer": 0x1C in slots, "strings_is_pointer": 0x18 in slots,
            "min_target": min(targets) if targets else None}


def relocate(buf: bytes, base: int = 0) -> bytearray:
    """Return a copy with every pointer slot rebased to base + offset and the
    RELOCATED flag set; mirrors the engine's in-place path."""
    h = header(buf)
    if h.flags & RELOCATED:
        raise BresError("already relocated")
    out = bytearray(buf)
    slots = pointer_slots(buf)
    for i, s in enumerate(slots):
        if i == 0:
            continue
        v = struct.unpack_from("<I", out, s)[0]
        struct.pack_into("<I", out, s, (v + base) & 0xFFFFFFFF)
    struct.pack_into("<I", out, 0x14, (h.table_ptr + base) & 0xFFFFFFFF)
    struct.pack_into("<H", out, 6, h.flags | RELOCATED)
    return out


def pointer_mask(buf: bytes, offset: int, words: int, slots: set | None = None) -> str:
    """'P' for pointer slots and '.' for scalars over a range of words."""
    slots = set(pointer_slots(buf)) if slots is None else slots
    return "".join("P" if offset + 4 * i in slots else "." for i in range(words))


def pool_string(buf: bytes, ptr: int) -> str:
    """String pool entries are u32 length, bytes, NUL; pointers aim at the bytes."""
    n = struct.unpack_from("<I", buf, ptr - 4)[0]
    if ptr + n > len(buf):
        raise BresError("string out of bounds")
    return buf[ptr:ptr + n].decode("latin-1")
