"""Synthetic BRES/BDAE writer for tests. Produces files with the layout recover50.py reads.
Own synthetic data only; mirrors offsets documented in reverse-engineering/recover50.py.
"""
import io
import struct
import zipfile


class Blob:
    def __init__(self, header_size=0x40):
        self.b = bytearray(header_size)

    def add(self, data, align=4):
        while len(self.b) % align:
            self.b.append(0)
        off = len(self.b)
        self.b += data
        return off

    def u32s(self, *vals):
        return self.add(struct.pack('<%dI' % len(vals), *vals))

    def name(self, s):
        return self.add(s.encode() + b'\0', 1)

    def put(self, off, *vals):
        struct.pack_into('<%dI' % len(vals), self.b, off, *vals)


def build_bdae(mesh=True, animation=True, bad_index=False, decreasing_time=False):
    x = Blob()
    root = x.add(bytes(0x74))
    if mesh:
        # 4 vertices, stride 20: position f32x3 @0 (type 6), uv f32x2 @12 (type 6)
        verts = struct.pack('<20f', 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 1, 1, 0, 1, 1)
        vbuf = x.add(verts)
        offs, types, flags = x.u32s(0, 12), x.u32s(6, 6), x.u32s(0, 0)
        desc = x.u32s(20, 2, offs, 0, types, 0, flags, vbuf)
        idx = struct.pack('<6H', 0, 1, 2, 2, 1, 4 if bad_index else 3)
        ibuf = x.add(idx)
        mat = x.name('mat_synthetic')
        group = x.add(struct.pack('<15I', 0, mat, 2, 0, 0, 0, 6, ibuf, 0, 0, 0, 0, 0, 0, 0))
        geo = x.u32s(0, 4, desc, 1, group)
        pname = x.name('part_synthetic')
        parts = x.add(struct.pack('<4I', pname, 0, 0, geo))
        x.put(root + 0x4c, 1, parts)
    if animation:
        times = x.add(struct.pack('<3i', 0, 10, 5 if decreasing_time else 20))
        vals = x.add(struct.pack('<12f', 0, 0, 0, 1, 0, 0, 0.7071068, 0.7071068, 0, 0, 1, 0))
        tdesc = x.u32s(0, 3, times, 0, 12, vals)
        tname = x.name('Bone_A-node-rotation')
        tracks = x.add(struct.pack('<9I', tname, 0, tdesc, 0, 0, 0, 0, 0, 0))
        cname = x.name('idle')
        clips = x.add(struct.pack('<3I', cname, 0, 20))
        x.put(root + 16, 1, tracks)
        x.put(root + 28, 1, clips)
    x.b[0:6] = b'BRES\xfe\xff'
    x.put(28, root)
    x.put(12, len(x.b))
    return bytes(x.b)


def build_ipa(files):
    """files: {pack_name: {inner_name: bytes}} -> IPA bytes with nested .pack zips."""
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as ipa:
        for pack, inner in files.items():
            pb = io.BytesIO()
            with zipfile.ZipFile(pb, 'w', zipfile.ZIP_DEFLATED) as p:
                for n, b in inner.items():
                    p.writestr(n, b)
            ipa.writestr('Payload/Synthetic.app/' + pack, pb.getvalue())
    return out.getvalue()
