"""Read one explicitly selected native TV identity and print only its fingerprint."""
import argparse
import hashlib
import ipaddress
import json
from urllib.parse import urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, ProxyHandler, Request


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("origin", help="Explicit LAN native API origin, for example http://192.168.1.20:8001")
    args = parser.parse_args()
    try:
        value = urlsplit(args.origin)
        address = ipaddress.IPv4Address(value.hostname)
        port = value.port
        if (value.scheme != "http" or not address.is_private or address.is_loopback or address.is_link_local
                or address.is_unspecified or address.is_multicast or value.username or value.password
                or value.query or value.fragment or value.path not in {"", "/"}
                or (port is not None and not 1 <= port <= 65535)):
            raise ValueError("An explicit private IPv4 native TV origin is required")
        opener = build_opener(ProxyHandler({}), NoRedirect())
        with opener.open(Request(args.origin.rstrip("/") + "/api/v2/", headers={"Accept": "application/json"}), timeout=5) as response:
            raw = response.read(131073)
            if len(raw) > 131072:
                raise ValueError("Invalid native response")
            data = json.loads(raw)
        device = data.get("device") or {}
        identity = device.get("duid") or data.get("id")
        if not isinstance(identity, str) or not identity or len(identity) > 512:
            raise ValueError("Native TV identity is missing")
        print("COREVO_TV_FINGERPRINT=" + hashlib.sha256(identity.encode()).hexdigest())
    except (OSError, ValueError, TypeError, AttributeError):
        parser.exit(2, "Could not read a valid native TV identity. No configuration was changed.\n")


if __name__ == "__main__":
    main()
