"""Minimal 32-bit Mach-O reader for static analysis of a locally supplied executable.

Pure standard library. Reads headers, segments, sections, the symbol table,
indirect symbols (to name import stubs) and LC_ENCRYPTION_INFO. It never
writes the binary nor copies its bytes elsewhere.
"""
from __future__ import annotations

import hashlib
import struct
from dataclasses import dataclass, field

MH_MAGIC = 0xFEEDFACE
FAT_MAGIC = 0xCAFEBABE
CPU_TYPE_ARM = 12
LC_SEGMENT = 0x1
LC_SYMTAB = 0x2
LC_UNIXTHREAD = 0x5
LC_DYSYMTAB = 0xB
LC_UUID = 0x1B
LC_ENCRYPTION_INFO = 0x21
S_SYMBOL_STUBS = 0x8
S_LAZY_SYMBOL_POINTERS = 0x7
S_NON_LAZY_SYMBOL_POINTERS = 0x6
INDIRECT_SYMBOL_LOCAL = 0x80000000
INDIRECT_SYMBOL_ABS = 0x40000000


class MachOError(ValueError):
    pass


@dataclass
class Section:
    segname: str
    sectname: str
    addr: int
    size: int
    offset: int
    flags: int
    reserved1: int
    reserved2: int

    @property
    def kind(self) -> int:
        return self.flags & 0xFF

    def contains(self, va: int) -> bool:
        return self.addr <= va < self.addr + self.size


@dataclass
class Segment:
    name: str
    vmaddr: int
    vmsize: int
    fileoff: int
    filesize: int
    sections: list = field(default_factory=list)


@dataclass
class Symbol:
    name: str
    type: int
    sect: int
    desc: int
    value: int

    @property
    def external(self) -> bool:
        return bool(self.type & 0x01)

    @property
    def defined(self) -> bool:
        return (self.type & 0x0E) == 0x0E


def _cstr(buf: bytes, off: int, limit: int = 4096) -> str:
    end = buf.find(b"\0", off, off + limit)
    if end < 0:
        raise MachOError("unterminated string at 0x%x" % off)
    return buf[off:end].decode("utf-8", "replace")


class MachO:
    """Parsed thin ARM Mach-O image (a fat file is reduced to its ARM slice)."""

    def __init__(self, data: bytes, prefer_subtype: int | None = None):
        self.file_sha256 = hashlib.sha256(data).hexdigest()
        self.slice_offset = 0
        magic = struct.unpack_from(">I", data, 0)[0]
        if magic == FAT_MAGIC:
            data, self.slice_offset = self._pick_slice(data, prefer_subtype)
        self.data = data
        if len(data) < 28 or struct.unpack_from("<I", data, 0)[0] != MH_MAGIC:
            raise MachOError("not a 32-bit little-endian Mach-O")
        (_, self.cputype, self.cpusubtype, self.filetype, ncmds, sizeofcmds,
         self.flags) = struct.unpack_from("<7I", data, 0)
        self.segments: list[Segment] = []
        self.sections: list[Section] = []
        self.symbols: list[Symbol] = []
        self.indirect: list[int] = []
        self.encryption = None
        self.uuid = None
        self.entry = None
        off = 28
        end = 28 + sizeofcmds
        if end > len(data):
            raise MachOError("load commands exceed file")
        for _ in range(ncmds):
            cmd, size = struct.unpack_from("<2I", data, off)
            if size < 8 or off + size > end:
                raise MachOError("bad load command size")
            self._load_command(cmd, off, size)
            off += size

    # ------------------------------------------------------------------ parse
    @staticmethod
    def _pick_slice(data: bytes, prefer_subtype):
        n = struct.unpack_from(">I", data, 4)[0]
        best = None
        for i in range(n):
            cpu, sub, off, size, _align = struct.unpack_from(">5I", data, 8 + 20 * i)
            if cpu != CPU_TYPE_ARM:
                continue
            if best is None or sub == prefer_subtype:
                best = (off, size)
        if best is None:
            raise MachOError("fat file without an ARM slice")
        return data[best[0]:best[0] + best[1]], best[0]

    def _load_command(self, cmd: int, off: int, size: int) -> None:
        d = self.data
        if cmd == LC_SEGMENT:
            segname = d[off + 8:off + 24].rstrip(b"\0").decode()
            vmaddr, vmsize, fileoff, filesize, _maxp, _initp, nsects, _fl = struct.unpack_from("<8I", d, off + 24)
            seg = Segment(segname, vmaddr, vmsize, fileoff, filesize)
            p = off + 56
            for _ in range(nsects):
                sectname = d[p:p + 16].rstrip(b"\0").decode()
                sname = d[p + 16:p + 32].rstrip(b"\0").decode()
                addr, ssize, soff, _al, _ro, _nr, flags, r1, r2 = struct.unpack_from("<9I", d, p + 32)
                s = Section(sname, sectname, addr, ssize, soff, flags, r1, r2)
                seg.sections.append(s)
                self.sections.append(s)
                p += 68
            self.segments.append(seg)
        elif cmd == LC_SYMTAB:
            symoff, nsyms, stroff, strsize = struct.unpack_from("<4I", d, off + 8)
            strtab = d[stroff:stroff + strsize]
            for i in range(nsyms):
                strx, typ, sect, desc, value = struct.unpack_from("<IBBhI", d, symoff + 12 * i)
                name = _cstr(strtab, strx) if 0 < strx < strsize else ""
                self.symbols.append(Symbol(name, typ, sect, desc & 0xFFFF, value))
        elif cmd == LC_DYSYMTAB:
            vals = struct.unpack_from("<18I", d, off + 8)
            indirectsymoff, nindirect = vals[12], vals[13]
            self.indirect = list(struct.unpack_from("<%dI" % nindirect, d, indirectsymoff))
        elif cmd == LC_ENCRYPTION_INFO:
            cryptoff, cryptsize, cryptid = struct.unpack_from("<3I", d, off + 8)
            self.encryption = {"cryptoff": cryptoff, "cryptsize": cryptsize, "cryptid": cryptid}
        elif cmd == LC_UUID:
            self.uuid = d[off + 8:off + 24].hex()
        elif cmd == LC_UNIXTHREAD:
            flavor, count = struct.unpack_from("<2I", d, off + 8)
            if flavor == 1 and count >= 17:  # ARM_THREAD_STATE: r0..r12, sp, lr, pc, cpsr
                self.entry = struct.unpack_from("<17I", d, off + 16)[15]

    # ---------------------------------------------------------------- helpers
    @property
    def encrypted(self) -> bool:
        return bool(self.encryption and self.encryption["cryptid"])

    def section(self, sectname: str, segname: str | None = None) -> Section | None:
        for s in self.sections:
            if s.sectname == sectname and (segname is None or s.segname == segname):
                return s
        return None

    def section_at(self, va: int) -> Section | None:
        for s in self.sections:
            if s.contains(va):
                return s
        return None

    def va_to_off(self, va: int) -> int | None:
        for seg in self.segments:
            if seg.vmaddr <= va < seg.vmaddr + seg.filesize:
                return seg.fileoff + va - seg.vmaddr
        return None

    def read(self, va: int, n: int) -> bytes:
        off = self.va_to_off(va)
        if off is None or off + n > len(self.data):
            raise MachOError("va 0x%x not file backed" % va)
        return self.data[off:off + n]

    def u32(self, va: int) -> int:
        return struct.unpack("<I", self.read(va, 4))[0]

    def cstring_at(self, va: int, limit: int = 1024) -> str | None:
        """String starting exactly at va inside a C-string-like section, else None."""
        s = self.section_at(va)
        if s is None or s.sectname not in ("__cstring", "__const", "__objc_methname", "__objc_classname"):
            return None
        off = self.va_to_off(va)
        if off is None:
            return None
        end = self.data.find(b"\0", off, off + limit)
        if end <= off:
            return None
        raw = self.data[off:end]
        if any(c < 0x09 or (0x0D < c < 0x20) for c in raw):
            return None
        return raw.decode("utf-8", "replace")

    def import_stubs(self) -> dict[int, str]:
        """Map stub / pointer slot address -> imported symbol name."""
        out: dict[int, str] = {}
        for s in self.sections:
            if s.kind == S_SYMBOL_STUBS and s.reserved2:
                step = s.reserved2
            elif s.kind in (S_LAZY_SYMBOL_POINTERS, S_NON_LAZY_SYMBOL_POINTERS):
                step = 4
            else:
                continue
            for i in range(s.size // step):
                k = s.reserved1 + i
                if k >= len(self.indirect):
                    break
                idx = self.indirect[k]
                if idx & (INDIRECT_SYMBOL_LOCAL | INDIRECT_SYMBOL_ABS) or idx >= len(self.symbols):
                    continue
                out[s.addr + i * step] = self.symbols[idx].name
        return out

    def defined_functions(self) -> dict[int, str]:
        text = self.section("__text", "__TEXT")
        out = {}
        for sym in self.symbols:
            if sym.defined and not (sym.type & 0xE0) and text and text.contains(sym.value & ~1) and sym.name:
                out[sym.value & ~1] = sym.name
        return out

    def summary(self) -> dict:
        return {
            "sha256": self.file_sha256,
            "slice_offset": self.slice_offset,
            "cputype": self.cputype,
            "cpusubtype": self.cpusubtype,
            "filetype": self.filetype,
            "flags": self.flags,
            "pie": bool(self.flags & 0x200000),
            "uuid": self.uuid,
            "entry": self.entry,
            "encryption": self.encryption,
            "segments": [{"name": g.name, "vmaddr": g.vmaddr, "vmsize": g.vmsize} for g in self.segments],
            "sections": [{"seg": s.segname, "sect": s.sectname, "addr": s.addr, "size": s.size} for s in self.sections],
            "symbols": len(self.symbols),
            "indirect_symbols": len(self.indirect),
        }
