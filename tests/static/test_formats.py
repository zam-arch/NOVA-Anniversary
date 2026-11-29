"""Synthetic fixtures for the BRES relocation table and the .bin stream cipher."""
import random
import struct
import unittest

import _paths  # noqa: F401
import bres_reloc as br
import gl_crypt


def make_bres(extra_pointers=1):
    """Header, relocation table, string pool and a root of (count, pointer) pairs."""
    n = 3 + extra_pointers
    table_off = 0x20
    pool = table_off + 4 * n
    name = b"node"
    strings = struct.pack("<I", len(name)) + name + b"\0"
    strings += b"\0" * (-len(strings) % 4)
    root = pool + len(strings)
    root_words = [1, pool + 4] + [0] * 4  # (count=1, pointer to "node")
    slots = [0x14, 0x18, 0x1C] + [root + 4]
    body = struct.pack("<%dI" % n, *slots) + strings + struct.pack("<%dI" % len(root_words), *root_words)
    size = 0x20 + len(body)
    hdr = struct.pack("<4sHH6I", b"BRES", 0xFFFE, 0, table_off, size, n, table_off, pool, root)
    return hdr + body, root, pool


class BresTests(unittest.TestCase):
    def test_header_and_check(self):
        buf, root, pool = make_bres()
        h = br.header(buf)
        self.assertEqual((h.count, h.table_offset, h.root), (4, 0x20, root))
        st = br.check(buf)
        self.assertTrue(st["root_is_pointer"] and st["strings_is_pointer"])
        self.assertEqual(st["pointers"], 3)

    def test_pointer_mask_and_strings(self):
        buf, root, pool = make_bres()
        self.assertEqual(br.pointer_mask(buf, root, 4), ".P..")
        self.assertEqual(br.pool_string(buf, struct.unpack_from("<I", buf, root + 4)[0]), "node")

    def test_relocate(self):
        buf, root, pool = make_bres()
        out = br.relocate(buf, base=0x10000000)
        self.assertEqual(struct.unpack_from("<I", out, root + 4)[0], 0x10000000 + pool + 4)
        self.assertEqual(struct.unpack_from("<I", out, 0x1C)[0], 0x10000000 + root)
        self.assertEqual(struct.unpack_from("<I", out, 0x14)[0], 0x10000000 + 0x20)
        self.assertTrue(struct.unpack_from("<H", out, 6)[0] & br.RELOCATED)
        with self.assertRaises(br.BresError):
            br.relocate(bytes(out))

    def test_rejects(self):
        buf, _, _ = make_bres()
        with self.assertRaises(br.BresError):
            br.header(b"BREZ" + buf[4:])
        with self.assertRaises(br.BresError):
            br.header(buf + b"\0\0\0\0")  # size field mismatch
        bad = bytearray(buf)
        struct.pack_into("<I", bad, 0x20 + 12, len(buf) + 8)  # slot outside file
        with self.assertRaises(br.BresError):
            br.check(bytes(bad))


def reference_decrypt_words(data, seed):
    """Second, list-based transliteration of the full-word path (independent check)."""
    states = []
    s = seed
    for _ in range(6 * (len(data) // 4)):
        s = (s * 1664525 + 1013904223) & 0xFFFFFFFF
        states.append(s)
    out = bytearray()
    for k in range(len(data) // 4):
        st = states[6 * k:6 * k + 6]
        r = (st[1] >> 16) & 31
        w = int.from_bytes(data[4 * k:4 * k + 4], "little")
        if st[0] & 0x10000:
            w = ((w >> r) | (w << (32 - r))) & 0xFFFFFFFF
        else:
            w = ((w << r) | (w >> (32 - r))) & 0xFFFFFFFF
        key = 0
        for x in st[2:]:
            key = (key << 8) | ((x >> 16) & 0xFF)
        out += (w ^ key).to_bytes(4, "little")
    return bytes(out)


class CryptTests(unittest.TestCase):
    def test_roundtrip_all_tail_lengths(self):
        rng = random.Random(7)
        for n in list(range(0, 13)) + [4095, 4096, 4097, 4099, 9001]:
            p = bytes(rng.randrange(256) for _ in range(n))
            c = gl_crypt.encrypt(p)
            self.assertEqual(len(c), n)
            self.assertEqual(gl_crypt.decrypt(c), p)
            if n >= 8:
                self.assertNotEqual(c, p)

    def test_independent_word_path(self):
        rng = random.Random(9)
        c = bytes(rng.randrange(256) for _ in range(256))
        self.assertEqual(gl_crypt.decrypt(c)[:256], reference_decrypt_words(c, gl_crypt.SEED))

    def test_keystream_restarts_every_chunk(self):
        p = b"<?xml version=\"1.0\"?>".ljust(4096, b" ")
        c = gl_crypt.encrypt(p * 2)
        self.assertEqual(c[:4096], c[4096:])

    def test_tail_is_content_independent_keystream(self):
        a = gl_crypt.encrypt(b"\0" * 7)
        b = gl_crypt.encrypt(b"\0" * 4 + b"\x01\0\0")
        self.assertEqual(a[:4], b[:4])
        self.assertNotEqual(a[4:], b[4:])


if __name__ == "__main__":
    unittest.main()
