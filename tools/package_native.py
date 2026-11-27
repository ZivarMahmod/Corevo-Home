"""Package the separately installed native Home component; no TV or signing access."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import zipfile

try:
    from .build_native import NATIVE_NAMES, regular_file, resource_files
except ImportError:
    from build_native import NATIVE_NAMES, regular_file, resource_files

ROOT = Path(__file__).resolve().parents[1]
MAX_FILE = 8 * 1024 * 1024
MAX_TOTAL = 32 * 1024 * 1024


def digest(data):
    return hashlib.sha256(data).hexdigest()


def payload(root=ROOT):
    root = Path(root)
    native = root / "Vetro-kallkod/app/native/dock"
    files = {}

    def include(name, source):
        try:
            source = regular_file(source)
        except ValueError as error:
            raise ValueError(f"Missing/unsafe native package input: {name}. Build native source and retain license notices first.") from error
        if source.stat().st_size > MAX_FILE:
            raise ValueError("Native package input exceeds its size limit")
        files[name] = source.read_bytes()

    for name in NATIVE_NAMES:
        include("native/" + name, native / name)
    # A stale host build cannot add credentials or other files to the release:
    # only the exact checked-in resource set is considered.
    for relative, source in resource_files(root / "Vetro-kallkod/dock/res"):
        name = "native/res/" + relative.as_posix()
        include(name, native / "res" / relative)
        if digest(files[name]) != digest(source.read_bytes()):
            raise ValueError("Packaged native resource differs from its source")
    for name, source in {
        "LICENSE": root / "LICENSE", "NOTICE.md": root / "NOTICE.md",
        "licenses/Vetro-MIT.txt": root / "Vetro-kallkod/LICENSE",
        "licenses/Phosphor-MIT.txt": root / "licenses/Phosphor-MIT.txt",
        "licenses/Corevo-R5-MIT.txt": root / "LICENSE-R5-MIT.txt",
    }.items():
        include(name, source)
    if sum(map(len, files.values())) > MAX_TOTAL:
        raise ValueError("Native package exceeds its total size limit")
    info = {"schemaVersion": 1, "format": "corevo-home-native", "targetFramework": "netcoreapp3.1",
            "requiresCompatibleRootedTV": True, "installationPerformed": False,
            "files": {name: digest(data) for name, data in sorted(files.items())}}
    files["native-manifest.json"] = (json.dumps(info, sort_keys=True, indent=2) + "\n").encode()
    files["SHA256SUMS"] = "".join(f"{digest(data)}  {name}\n" for name, data in sorted(files.items())).encode()
    return files


def package_native(destination, root=ROOT):
    destination = Path(destination).absolute()
    for output in (destination, destination.with_name(destination.name + ".sha256")):
        if output.is_symlink() or any(p.is_symlink() for p in output.parents):
            raise ValueError("Linked native archive output is not allowed")
    files = payload(root)
    destination.parent.mkdir(parents=True, exist_ok=True)
    # Fixed metadata makes repeated packaging of the same build reproducible.
    with tempfile.NamedTemporaryFile(prefix=".corevo-native-", suffix=".zip", dir=destination.parent, delete=False) as handle:
        temporary = Path(handle.name)
    try:
        with zipfile.ZipFile(temporary, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
            for name, data in sorted(files.items()):
                info = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
                info.create_system = 3
                info.external_attr = 0o644 << 16
                info.compress_type = zipfile.ZIP_DEFLATED
                archive.writestr(info, data)
        temporary.replace(destination)
    finally:
        temporary.unlink(missing_ok=True)
    sha = digest(destination.read_bytes())
    destination.with_name(destination.name + ".sha256").write_text(sha + "  " + destination.name + "\n")
    return {"artifact": destination.name, "sha256": sha, "files": len(files),
            "signed": False, "installationPerformed": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--destination", type=Path, default=ROOT / "dist")
    args = parser.parse_args()
    result = package_native(args.destination / "corevo-home-native.zip")
    # The standalone plugin carries its source licenses inside its JS strings.
    subprocess.run(["node", str(ROOT / "tools/tv-home-router/build.cjs"),
                    str((args.destination / "corevo-home-plugin.json").absolute())], check=True)
    print(json.dumps(result, sort_keys=True))
    print("Native ZIP and plugin JSON are separate components. Neither command installs them or changes Vetro.")


if __name__ == "__main__":
    main()
