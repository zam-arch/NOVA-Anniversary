"""Acceso de solo lectura a la copia local autorizada del IPA (nunca se publica)."""
from __future__ import annotations

import hashlib
import io
import os
import zipfile
from pathlib import Path

IPA_SHA256 = "8fa64d2169ba9e4f264c708872ddf30151ed14455be48f7937907a582a956772"
REPO = Path(__file__).resolve().parents[2]
DEFAULT_IPA = REPO / "local" / "originals" / "nova-ipad-1.0.6.ipa"


def locate_ipa() -> Path | None:
    env = os.environ.get("NOVA_IPA")
    for p in ([Path(env)] if env else []) + [DEFAULT_IPA]:
        if p.exists():
            return p
    return None


def file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


class IpaSource:
    def __init__(self, path: Path, verify: bool = True):
        self.path = Path(path)
        if verify and file_sha256(self.path) != IPA_SHA256:
            raise ValueError("el IPA no coincide con la referencia 1.0.6")
        self.zip = zipfile.ZipFile(self.path)
        self._packs = {}

    def pack_names(self):
        return sorted(Path(n).stem for n in self.zip.namelist() if n.endswith(".pack"))

    def pack(self, name: str) -> zipfile.ZipFile:
        if name not in self._packs:
            member = next(n for n in self.zip.namelist() if n.endswith("/" + name + ".pack"))
            self._packs[name] = zipfile.ZipFile(io.BytesIO(self.zip.read(member)))
        return self._packs[name]

    def bdae(self, pack: str, model: str) -> bytes:
        return self.pack(pack).read("meshes_bin/" + model + ".bdae")

    def bdae_names(self, pack: str):
        return sorted(Path(n).stem for n in self.pack(pack).namelist() if n.lower().endswith(".bdae"))
