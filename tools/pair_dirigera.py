"""Pair the existing IKEA hub; never print its authorization code or token."""
import argparse
import asyncio
import base64
import hashlib
from pathlib import Path
import secrets
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server.dirigera import Dirigera, DirigeraError, load_private, write_private


def code_challenge(verifier):
    return base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("ascii")).digest()).rstrip(b"=").decode("ascii")


async def start(host, sha256, pending):
    pending = Path(pending)
    if pending.exists() or pending.is_symlink():
        raise ValueError("En väntande parkoppling finns redan. Kontrollera den först.")
    hub = Dirigera(host, sha256)
    verifier = secrets.token_urlsafe(96)
    try:
        result = await hub.request("GET", "/v1/oauth/authorize", params={"audience": "homesmart.local",
            "response_type": "code", "code_challenge": code_challenge(verifier), "code_challenge_method": "S256"})
        code = result.get("code") if isinstance(result, dict) else None
        if not isinstance(code, str) or not 1 <= len(code) <= 512 or any(ord(char) < 33 or ord(char) > 126 for char in code):
            raise DirigeraError("hub-pairing-response-invalid")
        write_private(pending, {"host": hub.host, "sha256": sha256, "verifier": verifier, "code": code, "createdAt": time.time()})
    finally:
        await hub.close()


async def finish(pending, destination):
    pending, destination = Path(pending), Path(destination)
    if destination.exists() or destination.is_symlink():
        raise ValueError("En sparad hubbanslutning finns redan. Ingen nyckel skrivs över.")
    value = load_private(pending)
    if (set(value) != {"host", "sha256", "verifier", "code", "createdAt"}
            or type(value["createdAt"]) not in {int, float} or not 0 <= time.time() - value["createdAt"] <= 300
            or not isinstance(value["verifier"], str) or len(value["verifier"]) != 128
            or not isinstance(value["code"], str) or not 1 <= len(value["code"]) <= 512):
        raise ValueError("Den väntande parkopplingen är ogiltig eller äldre än fem minuter. Starta om parkopplingen.")
    hub = Dirigera(value["host"], value["sha256"])
    try:
        result = await hub.request("POST", "/v1/oauth/token", form={"code": value["code"], "name": "Corevo Home",
            "grant_type": "authorization_code", "code_verifier": value["verifier"]})
        token = result.get("access_token") if isinstance(result, dict) else None
        if not token:
            raise DirigeraError("hub-pairing-response-invalid")
        Dirigera(hub.host, hub.sha256, token)
        write_private(destination, {"host": hub.host, "sha256": hub.sha256, "token": token})
        pending.unlink()
    finally:
        await hub.close()


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    begin = sub.add_parser("start")
    begin.add_argument("--host", required=True)
    begin.add_argument("--fingerprint", required=True, help="Previously verified certificate SHA-256, lowercase hex")
    begin.add_argument("--pending", type=Path, required=True)
    complete = sub.add_parser("finish")
    complete.add_argument("--pending", type=Path, required=True)
    complete.add_argument("--destination", type=Path, required=True)
    args = parser.parse_args()
    if args.action == "start":
        await start(args.host, args.fingerprint, args.pending)
        print("Tryck kort på DIRIGERAs actionknapp och kör finish direkt efteråt. Använd inte återställningsknappen.")
    else:
        await finish(args.pending, args.destination)
        print("DIRIGERA är parkopplad. Nyckeln har sparats privat på servern; alla lampor läses från hubbens inventering.")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except (ValueError, OSError, DirigeraError) as error:
        print(str(error) if isinstance(error, (ValueError, DirigeraError)) else "Anslutningsfilen kunde inte hanteras.", file=sys.stderr)
        sys.exit(1)
