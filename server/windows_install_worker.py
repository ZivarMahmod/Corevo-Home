"""Run the owner-approved community installer using the Windows signing profile."""
import argparse
import asyncio
from contextlib import suppress
import hashlib
import ipaddress
from pathlib import Path
import re
import tempfile
from urllib.parse import urlsplit
from xml.etree.ElementTree import ParseError
from zipfile import BadZipFile

from aiohttp import ClientError, ClientSession, ClientTimeout, WSMsgType

from .community import MAX_PACKAGE, CommunityError, decode
from .community_tizen import CLI_VERSION, MAX_OUTPUT, file_sha256, identity, run

CLI_SHA = "9f16d0f699c68843ee4fdc72b8614f4a6d6eeab95a1dadde894eba952e6f9b9e"


async def serve(socket, cli, tv):
    async with asyncio.timeout(10):
        if (await run(cli, "--version", timeout=8)).decode().strip() != CLI_VERSION:
            raise CommunityError("cli-version")
    with tempfile.TemporaryDirectory(prefix="corevo-tv-job-") as work:
        path = Path(work) / "package.wgt"
        staged = None
        async for message in socket:
            if message.type != WSMsgType.TEXT:
                return
            try:
                command = message.json()
                action = command["action"]
                if action == "identify":
                    result = {"tv": decode(await run(cli, "tv", tv, "--json")), "cliVersion": CLI_VERSION}
                elif action == "inventory":
                    result = decode(await run(cli, "installed", "--tv", tv, "--json"))
                elif action == "stage":
                    staged = None
                    path.unlink(missing_ok=True)
                    size, package = command["size"], command["package"]
                    if type(size) is not int or not 0 < size <= MAX_PACKAGE:
                        raise CommunityError("worker-package-size")
                    digest = hashlib.sha256()
                    with path.open("xb") as output:
                        while size:
                            frame = await socket.receive(timeout=25)
                            if frame.type != WSMsgType.BINARY or not 0 < len(frame.data) <= size:
                                return
                            size -= len(frame.data)
                            output.write(frame.data)
                            digest.update(frame.data)
                    expected = tuple(package[key] for key in ("appId", "packageId", "version", "minTizen"))
                    if digest.hexdigest() != package["sha256"] or identity(path) != expected:
                        raise CommunityError("worker-manifest-mismatch")
                    staged = expected
                    result = None
                elif action == "install" and staged:
                    expected, staged = staged, None
                    result = decode(await run(cli, "install", path, "--tv", tv, "--tizen-cert", "public",
                                              "--own-id", "--yes", "--json", timeout=125))
                    if (result.get("ok") is not True or result.get("via") == "tvstore" or
                            (result.get("appId"), result.get("packageId")) != expected[:2]):
                        raise CommunityError("worker-install-unconfirmed")
                elif action == "discard":
                    staged = None
                    path.unlink(missing_ok=True)
                    result = None
                else:
                    raise CommunityError("worker-invalid-command")
                await socket.send_json({"ok": True, "result": result})
            except (ValueError, OSError, KeyError, TypeError, CommunityError, asyncio.TimeoutError, BadZipFile, ParseError):
                await socket.send_json({"ok": False})


async def connect(args, key):
    async with ClientSession(timeout=ClientTimeout(total=None, sock_connect=8), trust_env=False) as session:
        while True:
            with suppress(ClientError, OSError, asyncio.TimeoutError):
                async with session.ws_connect(args.url, headers={"Authorization": "Bearer " + key, "Host": args.host},
                                              max_msg_size=MAX_OUTPUT) as socket:
                    await serve(socket, args.cli, str(args.tv))
            await asyncio.sleep(3)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", required=True, help="Loopback URL routed through the pinned SSH tunnel")
    parser.add_argument("--host", required=True, help="Corevo TV server's configured Host header")
    parser.add_argument("--token-file", type=Path, required=True)
    parser.add_argument("--cli", type=Path, required=True)
    parser.add_argument("--tv", type=ipaddress.IPv4Address, required=True)
    args = parser.parse_args()
    endpoint = urlsplit(args.url)
    if (endpoint.scheme != "http" or endpoint.hostname != "127.0.0.1" or endpoint.username is not None
            or endpoint.query or endpoint.fragment or endpoint.path != "/internal/community/worker"
            or not re.fullmatch(r"[A-Za-z0-9.-]+:\d{1,5}", args.host) or not args.tv.is_private):
        parser.error("Invalid worker endpoint or TV address")
    cli = args.cli.resolve(strict=True)
    if file_sha256(cli) != CLI_SHA:
        parser.error("Unexpected Apps2Samsung CLI build")
    args.cli = cli
    key = args.token_file.read_text(encoding="ascii").strip()
    if not re.fullmatch(r"[a-f0-9]{64}", key):
        parser.error("Invalid worker token")
    asyncio.run(connect(args, key))


if __name__ == "__main__":
    main()
