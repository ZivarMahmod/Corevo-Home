"""Build current unsigned TV artifacts from complete sources; never install them."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
from xml.etree import ElementTree as ET
import zipfile

ROOT = Path(__file__).resolve().parents[1]
HOME_INPUTS = (
    "OSM-LICENSE.txt", "Outfit-OFL.txt", "SunCalc-LICENSE.txt",
    "ambient-archipelago.svg", "ambient-aurora.svg", "ambient-desert.svg",
    "app-icon.png", "app.js", "asset-provenance.json", "backgrounds.svg",
    "bus-gps.js", "config.xml", "corevo-symbol.svg", "daylight.js",
    "garage-config.js", "index.html", "kvarteret.js", "monitor-adapter.js",
    "naromrade-data.js", "naromrade-engine.js", "outfit.woff2", "qrcode.js",
    "quick-home.js", "style.css", "transit.js",
)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def widget_identity(data):
    widget = ET.fromstring(data)
    application = widget.find("{http://tizen.org/ns/widgets}application")
    return {"version": widget.get("version"), "appId": application.get("id"), "packageId": application.get("package")}


def write_widget(target, files):
    target.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(target, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for name, data in sorted(files.items()):
            info = zipfile.ZipInfo(name, date_time=(2026, 11, 14, 0, 0, 0))
            info.external_attr = 0o644 << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, data)


def inspect_widget(path):
    with zipfile.ZipFile(path) as archive:
        if archive.testzip() is not None:
            raise ValueError("Corrupt widget")
        names = archive.namelist()
        if len(names) != len(set(names)) or any(name.startswith("/") or ".." in Path(name).parts for name in names):
            raise ValueError("Unsafe widget paths")
        if any(name in names for name in ("author-signature.xml", "signature1.xml")):
            raise ValueError("Unsigned builder unexpectedly produced a signed widget")
        identity = widget_identity(archive.read("config.xml"))
        return {**identity, "path": path.name, "sha256": digest(path.read_bytes()), "signed": False,
                "payload": {name: digest(archive.read(name)) for name in sorted(names)}}


def build(destination, home_config_from=None, home_only=True, source_revision=None):
    destination = Path(destination)
    launcher = ROOT / "Corevo-Home-R2/source/home/launcher"
    files = {}
    if home_config_from is not None:
        with zipfile.ZipFile(home_config_from) as installed:
            if (widget_identity(installed.read("config.xml"))["appId"] != "GarageHome.launcher"
                    or not {"author-signature.xml", "signature1.xml"} <= set(installed.namelist())
                    or installed.getinfo("garage-config.js").file_size > 65536):
                raise ValueError("The configuration donor must be a signed GarageHome WGT")
            files["garage-config.js"] = installed.read("garage-config.js")
    for name in HOME_INPUTS:
        if name not in files:
            path = launcher / name
            if path.is_symlink() or not path.is_file():
                raise ValueError("Required Home input missing or not a regular file: " + name)
            files[name] = path.read_bytes()
        if name.endswith(".js"):
            subprocess.run(["node", "--check"], input=files[name], check=True, capture_output=True)
    expected = widget_identity(files["config.xml"])
    if expected["appId"] != "GarageHome.launcher" or expected["packageId"] != "GarageHome" or not re.fullmatch(
            r"[0-9]+\.[0-9]+\.[0-9]+", expected["version"] or ""):
        raise ValueError("Invalid Home manifest identity or version")
    preview_tag = b'<script src="preview-apps.js"></script>'
    if files["index.html"].count(preview_tag) != 1:
        raise ValueError("The Home preview fixture entry point changed")
    files["index.html"] = files["index.html"].replace(preview_tag, b"")
    files["LICENSE"] = (launcher.parent / "LICENSE").read_bytes()
    files["NOTICE.md"] = (ROOT / "NOTICE.md").read_bytes()
    for name in ["qrcode-generator-MIT.txt", "SunCalc-BSD-2-Clause.txt", "Outfit-OFL-1.1.txt", "ODbL-1.0.txt", "OSM-NOTICE.md"]:
        files["licenses/" + name] = (ROOT / "licenses" / name).read_bytes()
    files["MAP-SOURCE.txt"] = b"Fictional example map; no actual neighborhood or address. Source and custom-map contract: https://github.com/ZivarMahmod/Corevo-Home/tree/main/map-source\npython3 tools/regenerate_map.py\n"
    if source_revision is not None:
        head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
        if (not re.fullmatch(r"[a-f0-9]{40}", source_revision) or source_revision != head
                or subprocess.check_output(["git", "status", "--porcelain"], cwd=ROOT, text=True).strip()):
            raise ValueError("Source revision must match a clean checkout")
        files["corevo-build.json"] = json.dumps({"revision": head}, sort_keys=True).encode()
    home = destination / f"corevo-home-{expected['version']}.unsigned.wgt"
    write_widget(home, files)
    artifacts = [inspect_widget(home)]
    if home_only:
        return {"packages": artifacts}
    vetro_root = ROOT / "Vetro-kallkod/app"
    for native in ["native/TvState.dll", "native/dock/tvlauncher-dotnet.dll"]:
        if not (vetro_root / native).is_file():
            raise ValueError("Native Vetro input missing; run tools/build_native.py --legacy-vetro: " + native)
    vetro = destination / "vetro-app-only-0.3.5.unsigned.wgt"
    script = "const b=require('./build.cjs'),fs=require('fs'); fs.writeFileSync(process.argv[1],b.zip(b.collectFiles()));"
    subprocess.run(["node", "-e", script, str(vetro.absolute())], cwd=vetro_root, check=True)
    info = inspect_widget(vetro)
    if info["version"] != "0.3.5" or info["appId"] != "vetrotvapp.app":
        raise ValueError("Unexpected Vetro identity")
    info["integration"] = "app-only; TV root adapter/runtime and existing Samsung author signing remain operator prerequisites"
    artifacts.append(info)
    manifest = {"releaseStatus": "test-candidate", "packages": artifacts,
                "physicalInstallationPerformed": False,
                "signing": "No Samsung private keys in this delivery. Use the original author identity for an in-place Home upgrade."}
    if source_revision is not None:
        manifest["sourceRevision"] = head
    (destination / "tv-packages.json").write_text(json.dumps(manifest, indent=2) + "\n")
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--destination", type=Path, default=ROOT / "release")
    parser.add_argument("--home-config-from", type=Path, help="Retain garage-config.js from an approved signed Home WGT")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--home-only", dest="home_only", action="store_true",
                      help="Build Home only (default)")
    mode.add_argument("--legacy-vetro", dest="home_only", action="store_false",
                      help="Advanced build of Home and the historical full Vetro source path")
    parser.set_defaults(home_only=True)
    parser.add_argument("--source-revision", help="Embed the full Git revision of a clean checkout")
    args = parser.parse_args()
    result = build(args.destination, args.home_config_from, args.home_only, args.source_revision)
    for package in result["packages"]:
        print(package["path"], package["sha256"], "UNSIGNED — no TV installation performed")
