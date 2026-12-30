"""Agrupa los avisos de las dependencias cargadas por Cargo para Windows."""
from collections import defaultdict
from pathlib import Path
import json
import subprocess

root = Path(__file__).resolve().parent
manifest = json.loads(subprocess.check_output([
    "cargo", "metadata", "--format-version", "1", "--locked", "--offline", "--filter-platform", "x86_64-pc-windows-gnu"
], cwd=root))
notices = defaultdict(list)
lines = [
    "SURCO · Servidor de Windows",
    "",
    "Componentes auxiliares de runtime",
    "",
    "QuickJS-NG 0.19.0  https://github.com/quickjs-ng/quickjs/releases/tag/v0.19.0",
    "Véase runtime/LICENSE-QuickJS.txt.",
    "yt-dlp-ejs 0.9.0  https://pypi.org/project/yt-dlp-ejs/0.9.0/",
    "Véase runtime/yt_dlp_ejs-0.9.0.dist-info/licenses/LICENSE.",
    "",
    "La instalación de Windows aporta yt-dlp, FFmpeg y curl por separado.",
    "https://github.com/yt-dlp/yt-dlp   https://ffmpeg.org/   https://curl.se/",
    "",
    "Dependencias de compilación Rust",
    "",
]
for package in manifest["packages"]:
    if package["source"] is None:
        continue
    name, version = package["name"], package["version"]
    short = f"{name} {version}"
    lines.append(f"{short}  ·  {package['license']}  ·  https://crates.io/crates/{name}/{version}")
    path = Path(package["manifest_path"]).parent
    texts = [f for f in sorted(path.iterdir()) if f.is_file() and f.name.upper().startswith(("LICEN", "COPY", "NOTICE"))]
    if not texts:
        raise RuntimeError(f"Falta la licencia de {short}")
    for f in texts:
        notices[f.read_text(encoding="utf-8").strip()].append(short)

for notice, names in notices.items():
    lines.extend(["", "-" * 70, ", ".join(names), "", notice])
(root.parent / "Servidor" / "LICENCIAS.txt").write_text("\n".join(lines) + "\n",encoding="utf-8")
