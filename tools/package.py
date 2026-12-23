"""Build the portable, unpacked-extension distribution without third-party tooling."""
from pathlib import Path
import json
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
ext = root / "extension"
manifest = json.loads((ext / "manifest.json").read_text(encoding="utf-8"))
output = root / f'X-GIF-Ego-{manifest["version"]}.zip'
with ZipFile(output, "w", ZIP_DEFLATED) as z:
    for path in sorted(ext.rglob("*")):
        if path.is_file():
            z.write(path, path.relative_to(root))
    z.write(root / "安装说明.txt", "安装说明.txt")
    z.write(root / "LICENSE", "LICENSE")
    z.write(root / "README.md", "README.md")
with ZipFile(output) as z:
    assert z.testzip() is None
    for src in [manifest["background"]["service_worker"],"export.html",
                *manifest["icons"].values(),
                *(item for spec in manifest["content_scripts"] for item in spec["js"])]:
        assert z.read("extension/"+src) == (ext / src).read_bytes()
    print(output.name, len(z.namelist()), "files,",output.stat().st_size,"bytes")
