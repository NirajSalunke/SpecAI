"""Verify that the packaged SpecAI shell is a production MV3 popup."""

import argparse
import json
import re
from pathlib import Path
from zipfile import BadZipFile, ZipFile

POPUP = "src/popup/index.html"
ASSET = re.compile(r"assets/[a-zA-Z0-9_.-]+\.(js|css)")
IDENTITY = Path(__file__).resolve().parents[1] / "extension-identity.json"


def verify(path: Path, commit: str) -> None:
    with ZipFile(path) as archive:
        broken = archive.testzip()
        if broken:
            raise ValueError(f"ZIP entry failed its CRC check: {broken}")

        names = [entry.filename for entry in archive.infolist() if not entry.is_dir()]
        files = set(names)
        if len(files) != len(names):
            raise ValueError("ZIP contains duplicate files")
        if not {"manifest.json", POPUP} <= files:
            raise ValueError("ZIP must contain manifest.json at its root and the popup HTML")
        unexpected = sorted(name for name in files - {"manifest.json", POPUP} if not ASSET.fullmatch(name))
        if unexpected:
            raise ValueError(f"Unexpected files in the ZIP: {', '.join(unexpected)}")

        manifest = json.loads(archive.read("manifest.json"))
        allowed_keys = {"manifest_version", "name", "version", "description", "action", "key"}
        if set(manifest) - allowed_keys or manifest["manifest_version"] != 3:
            raise ValueError("Expected a permission-free, popup-only Manifest V3 shell")
        if manifest["action"] != {"default_popup": POPUP}:
            raise ValueError("The manifest must open the packaged popup")
        expected_key = json.loads(IDENTITY.read_text(encoding="utf-8"))["publicKey"]
        if not expected_key or manifest.get("key") != expected_key:
            raise ValueError("The manifest must contain the pinned extension public key")

        javascript = [archive.read(name).decode() for name in sorted(files) if name.endswith(".js")]
        html = archive.read(POPUP).decode()
        if any(re.search(r"/@vite/client|/@react-refresh|(?:localhost|127\.0\.0\.1):\d{2,5}", content)
               for content in [html, *javascript]):
            raise ValueError("ZIP contains dev-server or hot-reload code")
        scripts = re.findall(r'<script\b[^>]*\bsrc="([^"]+)"', html)
        if not scripts or any(not src.startswith("/assets/") or src[1:] not in files for src in scripts):
            raise ValueError("The popup must load packaged JavaScript")
        if not re.fullmatch(r"[0-9a-f]{40}", commit) or not any(commit in script for script in javascript):
            raise ValueError("The popup does not contain the expected commit SHA")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("zip", type=Path)
    parser.add_argument("--commit", required=True)
    args = parser.parse_args()
    try:
        verify(args.zip, args.commit)
    except (BadZipFile, KeyError, OSError, TypeError, ValueError) as error:
        parser.exit(1, f"Extension ZIP validation failed: {error}\n")
    print(f"Verified {args.zip.name}")


if __name__ == "__main__":
    main()
