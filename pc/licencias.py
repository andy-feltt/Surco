"""Agrupa las licencias de la aplicación de Windows y sus tipografías."""
from collections import defaultdict
from pathlib import Path
import json
import subprocess

root = Path(__file__).resolve().parent
host = next(line.split()[1] for line in subprocess.check_output(
    ["rustc", "-vV"], cwd=root, text=True
).splitlines() if line.startswith("host: "))
manifest = json.loads(subprocess.check_output([
    "cargo", "metadata", "--format-version", "1", "--locked", "--offline",
    "--filter-platform", host,
], cwd=root))
notices = defaultdict(list)
lines = [
    "SURCO · Reproductor para Windows",
    "",
    "Los avisos del servidor local y sus herramientas se encuentran en Servidor/LICENCIAS.txt.",
    "",
    "Componentes de la interfaz",
    "Microsoft.Web.WebView2 1.0.3800.47 · https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3800.47",
    "Jersey 10, Press Start 2P, Space Mono y DM Sans · SIL Open Font License 1.1",
    "",
    "Dependencias de Rust para " + host,
    "",
]


def add(path, label):
    notice = path.read_text(encoding="utf-8-sig").strip()
    if not notice:
        raise RuntimeError(f"Falta el aviso de {label}")
    notices[notice].append(label)


for font, name in (("jersey10", "Jersey 10"), ("pressstart2p", "Press Start 2P"),
                   ("spacemono", "Space Mono"), ("DM-Sans", "DM Sans")):
    add(root.parent / "web" / "fonts" / f"{font}-OFL.txt", name)

# Las versiones de estos avisos corresponden a la DLL de webview2-com-sys.
for file in ["LICENSE", "NOTICE"]:
    add(root / "avisos" / f"WebView2-{file}.txt", f"Microsoft.Web.WebView2 · {file}")

for package in manifest["packages"]:
    if package["source"] is None:
        continue
    name, version = package["name"], package["version"]
    label = f"{name} {version}"
    lines.append(f"{label}  ·  {package['license']}  ·  https://crates.io/crates/{name}/{version}")
    directory = Path(package["manifest_path"]).parent
    files = [path for path in sorted(directory.iterdir())
             if path.is_file() and path.name.upper().startswith(("LICEN", "COPY", "NOTICE"))]
    if not files and name in ("webview2-com", "webview2-com-sys", "webview2-com-macros"):
        # El proyecto wravery/webview2-rs conserva LICENSE en la raíz del repositorio.
        files = [root / "avisos" / "webview2-rs-LICENSE.txt"]
    if not files:
        raise RuntimeError(f"Falta la licencia de {label}")
    for path in files:
        add(path, label)

for notice, names in notices.items():
    lines.extend(["", "-" * 70, ", ".join(names), "", notice])

out = root / "target" / "LICENCIAS.txt"
out.parent.mkdir(exist_ok=True)
out.write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"Licencias verificadas en {out.name} ({len(notices)} textos).")
