"""Install an approved signed Corevo Home WGT under its existing identity."""
import argparse
import base64
import hashlib
import ipaddress
import json
from pathlib import Path
import subprocess
import sys
from urllib.parse import unquote
from urllib.request import ProxyHandler, build_opener
from xml.etree import ElementTree as ET
from zipfile import ZipFile

APP, PACKAGE = "GarageHome.launcher", "GarageHome"
CLI_SHA = "9f16d0f699c68843ee4fdc72b8614f4a6d6eeab95a1dadde894eba952e6f9b9e"
CLI_VERSION = "3.3.0+cc92eec46a756479c74adcbd9e297d7a8d82e6cd"


def inspect(widget):
    with ZipFile(widget) as archive:
        names = archive.namelist()
        if len(names) != len(set(names)) or archive.testzip() is not None:
            raise ValueError("WGT archive is invalid")
        manifest = ET.fromstring(archive.read("config.xml"))
        app = manifest.find("{http://tizen.org/ns/widgets}application")
        if app is None or (app.get("id"), app.get("package")) != (APP, PACKAGE):
            raise ValueError("WGT does not have the original Corevo Home identity")
        signatures = {"author-signature.xml", "signature1.xml"}
        author = None
        for signature in ("author-signature.xml", "signature1.xml"):
            signed = ET.fromstring(archive.read(signature))
            if signature == "author-signature.xml":
                author = "".join(signed.findtext(".//{*}X509Certificate").split())
            covered = set()
            for ref in signed.findall("./{*}SignedInfo/{*}Reference"):
                uri = ref.get("URI", "")
                if not uri or uri.startswith("#"):
                    continue
                name = unquote(uri)
                algo = ref.find("./{*}DigestMethod").get("Algorithm").rsplit("#", 1)[-1]
                actual = hashlib.new(algo, archive.read(name)).digest()
                if actual != base64.b64decode(ref.findtext("./{*}DigestValue")):
                    raise ValueError(f"WGT content differs from the signed digest: {name}")
                covered.add(name)
            if not (set(names) - signatures) <= covered:
                raise ValueError("WGT signature does not cover every payload file")
        return manifest.get("version"), author


def cli_json(cli, args):
    result = subprocess.run([str(cli), *args, "--json"], capture_output=True, text=True,
                            encoding="utf-8", errors="replace", timeout=180)
    if result.returncode:
        raise RuntimeError(f"Apps2Samsung stopped during {args[0]} (exit {result.returncode}). Check the TV before retrying.")
    return json.loads(result.stdout)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cli", type=Path, required=True)
    parser.add_argument("--tv", type=ipaddress.IPv4Address, required=True)
    parser.add_argument("--previous", type=Path, required=True, help="Previously approved signed Home package")
    parser.add_argument("widget", type=Path)
    args = parser.parse_args()
    cli = args.cli.resolve(strict=True)
    widget = args.widget.resolve(strict=True)
    with cli.open("rb") as executable:
        if hashlib.file_digest(executable, "sha256").hexdigest() != CLI_SHA:
            raise ValueError("Apps2Samsung CLI binary differs from the reviewed Windows 3.3.0 release")
    if subprocess.check_output([str(cli), "--version"], text=True, timeout=10).strip() != CLI_VERSION:
        raise ValueError("Unexpected Apps2Samsung CLI version")
    version, author = inspect(widget)
    _, previous_author = inspect(args.previous.resolve(strict=True))
    if not version or not author or author != previous_author:
        raise ValueError("The previous and new Home packages have different authorities")
    tv = str(args.tv)
    if not args.tv.is_private or args.tv.is_loopback:
        raise ValueError("The TV must use its private LAN address")
    opener = build_opener(ProxyHandler({}))
    with opener.open(f"http://{tv}:8001/api/v2/", timeout=4) as response:
        developer_ip = json.load(response)["device"]["developerIP"]
    if developer_ip == "127.0.0.1":
        with opener.open(f"http://{tv}:8077/relay", timeout=4) as response:
            relay = json.load(response)["relay"]
        if relay.get("listening") is not True or relay.get("port") != 26201:
            raise ValueError("The TV's installation relay is not listening on 26201")
    target = cli_json(cli, ["tv", tv])
    if target.get("ok") is not True or target.get("tizenVersion") != "6.0":
        raise ValueError("The expected Tizen 6.0 device did not answer the installer")
    before = cli_json(cli, ["installed", "--tv", tv])
    if not any(row.get("appId") == APP for row in before.get("apps", [])):
        raise ValueError("Original Corevo Home was not present in the inventory")
    result = cli_json(cli, ["install", str(widget), "--tv", tv, "--tizen-cert", "public", "--own-id", "--yes"])
    if result.get("ok") is not True or result.get("appId") != APP or result.get("packageId") != PACKAGE or result.get("via") == "tvstore":
        raise RuntimeError("Installation did not confirm the original Home identity over the direct route")
    after = cli_json(cli, ["installed", "--tv", tv])
    applications = {row.get("appId"): row.get("version") for row in after.get("apps", [])}
    if applications.get(APP) != version:
        raise RuntimeError("The TV did not report the expected Home version")
    if any(row.get("appId") not in applications for row in before.get("apps", [])):
        raise RuntimeError("Some previous apps are missing from the new inventory")
    print(f"Verified {APP} {version} in TV inventory.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
        print(error, file=sys.stderr)
        sys.exit(1)
