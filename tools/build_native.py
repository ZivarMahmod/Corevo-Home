"""Build native assemblies from source; never build a Vetro WGT or touch a TV."""
import argparse
import hashlib
from pathlib import Path
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]
NATIVE_NAMES = ("tvlauncher-dotnet.dll", "tvlauncher-dotnet.deps.json", "tvlauncher-dotnet.runtimeconfig.json")
FORBIDDEN = {".exe", ".pdb", ".p12", ".pfx", ".pem", ".key"}


def regular_file(path):
    path = Path(path)
    if path.is_symlink() or not path.is_file() or any(p.is_symlink() for p in path.parents):
        raise ValueError(f"Expected a regular build input: {path.name}")
    return path


def resource_files(directory):
    directory = Path(directory)
    if directory.is_symlink() or not directory.is_dir():
        raise ValueError("Native res directory is missing or linked")
    files = []
    for path in sorted(directory.rglob("*")):
        if path.is_symlink():
            raise ValueError("Linked native resource is not allowed")
        if path.is_file():
            if path.suffix.lower() in FORBIDDEN or path.name.endswith(".runtimeconfig.dev.json"):
                raise ValueError("Native resources contain a non-distributable build file")
            files.append((path.relative_to(directory), regular_file(path)))
    if not files:
        raise ValueError("Native resources are empty")
    return files


def copy_component(build, destination, names, source_resources=None):
    """Copy only runtime files and the exact current source asset set, never host output."""
    build, destination = Path(build), Path(destination)
    selected = [(Path(name), regular_file(build / name)) for name in names]
    if source_resources is not None:
        for relative, source in resource_files(source_resources):
            compiled = regular_file(build / "res" / relative)
            if hashlib.sha256(compiled.read_bytes()).digest() != hashlib.sha256(source.read_bytes()).digest():
                raise ValueError("Built native resource differs from its source")
            selected.append((Path("res") / relative, compiled))
    for relative, source in selected:
        target = destination / relative
        if target.is_symlink() or any(p.is_symlink() for p in target.parents):
            raise ValueError("Linked native output is not allowed")
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
    return [relative.as_posix() for relative, _ in selected]


def build_native(dotnet="dotnet", home_only=True, root=ROOT):
    root = Path(root)
    projects = [] if home_only else [
        ("Vetro-kallkod/app/native/TvState.csproj", "Vetro-kallkod/app/native",
         ("TvState.dll", "TvState.deps.json", "TvState.runtimeconfig.json"), None)]
    projects.append(("Vetro-kallkod/dock/Launcher.csproj", "Vetro-kallkod/app/native/dock",
                     NATIVE_NAMES, root / "Vetro-kallkod/dock/res"))
    result = {}
    for project, output, names, resources in projects:
        source = root / project
        subprocess.run([str(dotnet), "build", str(source), "-c", "Release",
                        "-p:UseSharedCompilation=false", "-p:UseAppHost=false",
                        "-p:DebugType=none", "-p:DebugSymbols=false",
                        "-p:Deterministic=true", "-p:PathMap=" + str(root.resolve()) + "=/_/src",
                        "--disable-build-servers"], check=True)
        result[output] = copy_component(source.parent / "bin/Release/netcoreapp3.1",
                                        root / output, names, resources)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dotnet", default="dotnet", help="Installed .NET SDK executable")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--home-only", dest="home_only", action="store_true",
                      help="Build the Corevo native selector/input component only (default)")
    mode.add_argument("--legacy-vetro", dest="home_only", action="store_false",
                      help="Advanced build of native projects for the historical full Vetro source path")
    parser.set_defaults(home_only=True)
    args = parser.parse_args()
    result = build_native(args.dotnet, args.home_only)
    for component, files in result.items():
        print(f"Built {component}: {len(files)} runtime files, target netcoreapp3.1")
    print("No WGT built and no TV changed. TV execution and physical Home acceptance are separate checks.")


if __name__ == "__main__":
    main()
