import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
for p in (ROOT / "reverse-engineering" / "static", Path(__file__).resolve().parent):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))
LOCAL_BIN = ROOT / "local" / "originals" / "NovaHD"
LOCAL_IPA = ROOT / "local" / "originals" / "nova-ipad-1.0.6.ipa"
