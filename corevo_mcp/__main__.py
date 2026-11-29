"""Dependency-free MCP stdio bridge to one configured Corevo server."""
import ipaddress
import json
import os
from pathlib import Path
import re
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, ProxyHandler, Request

from . import VETRO_KEYS, VETRO_SETTINGS

PROTOCOL = "2025-06-18"
KEYS = [*VETRO_KEYS, "home"]
WRITE_FIELDS = {
    "expected_revision": {"type": "string", "pattern": "^[a-f0-9]{64}$", "minLength": 64, "maxLength": 64},
    "idempotency_key": {"type": "string", "pattern": "^[A-Za-z0-9_.:-]{12,96}$", "minLength": 12, "maxLength": 96,
                        "description": "After an uncertain response, look up this key with corevo_operation. If resending, reuse the entire original command unchanged, including this key and expected_revision."},
}


def schema(properties=None, required=None):
    return {"type": "object", "properties": properties or {}, "required": required or [], "additionalProperties": False}


def definition(name, description, properties=None, required=None, write=False):
    return {"name": name, "description": description, "inputSchema": schema(properties, required),
            "annotations": {"readOnlyHint": not write, "destructiveHint": write, "openWorldHint": False}}


TOOLS = [
    definition("corevo_tv_status", "Read the configured TV identity, capabilities, current revision and shared control lease."),
    definition("corevo_apps", "List the actual app inventory of the configured television; no simulated apps."),
    definition("corevo_profile", "Read this user's personal view without changing the physical television."),
    definition("corevo_media_status", "Read configured HLS availability; this does not claim Samsung screen capture."),
    definition("corevo_operation", "Read this user's recorded command result by its idempotency key, including uncertain outcomes after a lost response.",
               {"idempotency_key": WRITE_FIELDS["idempotency_key"]}, ["idempotency_key"]),
    definition("corevo_control_acquire", "Acquire the shared TV control lease. Explicit owner takeover can interrupt another controller.",
               {"takeover": {"type": "boolean", "default": False}}, write=True),
    definition("corevo_control_release", "Release this user's TV control lease.", write=True),
    definition("corevo_key", "Send one supported remote key after reading state. The server validates role, identity, revision and replay key.",
               {**WRITE_FIELDS, "key": {"type": "string", "enum": KEYS}}, [*WRITE_FIELDS, "key"], write=True),
    definition("corevo_launch", "Launch one app from the current real inventory with the observed TV revision.",
               {**WRITE_FIELDS, "app_id": {"type": "string", "pattern": "^[A-Za-z0-9_.-]{1,120}$"}},
               [*WRITE_FIELDS, "app_id"], write=True),
    definition("corevo_tv_setting_set", "Change a picture setting when the trusted TV runtime/profile grants a fresh R3 capability. Read the current value and TV revision first. Revision checking and TV readback are required.",
               {**WRITE_FIELDS, "setting": {"type": "string", "enum": list(VETRO_SETTINGS)},
                "expected": {"type": "integer", "minimum": 0, "maximum": 50},
                "value": {"type": "integer", "minimum": 0, "maximum": 50}},
               [*WRITE_FIELDS, "setting", "expected", "value"], write=True),
]
BY_NAME = {entry["name"]: entry for entry in TOOLS}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None


class Client:
    def __init__(self, server_url, token):
        parsed = urlsplit(server_url)
        if (parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username
                or parsed.password or parsed.query or parsed.fragment or parsed.path not in {"", "/"}
                or any(ch in server_url for ch in "\r\n\0")):
            raise ValueError("COREVO_SERVER_URL must be one origin without credentials or a path")
        port = parsed.port
        if not re.fullmatch(r"[A-Za-z0-9_.-]{24,256}", token):
            raise ValueError("Invalid MCP token file")
        host = parsed.hostname
        host = f"[{ipaddress.IPv6Address(host).compressed}]" if ":" in host else host.encode("idna").decode("ascii").lower()
        suffix = f":{port}" if port is not None and port != {"http": 80, "https": 443}[parsed.scheme] else ""
        self.url, self.token = f"{parsed.scheme}://{host}{suffix}", token
        # Never inherit a machine proxy or follow a redirect with a bearer token.
        self.opener = build_opener(ProxyHandler({}), NoRedirect())

    def call(self, path, body=None):
        data = json.dumps(body, separators=(",", ":")).encode() if body is not None else None
        req = Request(self.url + "/api/v1/" + path, data=data,
                      headers={"Authorization": "Bearer " + self.token, "Accept": "application/json",
                               "Content-Type": "application/json"})
        try:
            with self.opener.open(req, timeout=12) as response:
                raw = response.read(1024 * 1024 + 1)
                if len(raw) > 1024 * 1024 or response.headers.get_content_type() != "application/json":
                    raise ValueError("Invalid server response")
                result = json.loads(raw)
                if not isinstance(result, dict):
                    raise ValueError("Invalid server response")
                return result, False
        except HTTPError as exc:
            # Server error codes are useful; never forward a proxy HTML error,
            # response headers or arbitrary upstream exception text to a model.
            try:
                payload = json.loads(exc.read(16384))
                code = payload["error"]["code"]
                if not isinstance(code, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", code):
                    raise ValueError()
            except (ValueError, KeyError, TypeError):
                code = "server-request-rejected"
            return {"error": {"code": code, "httpStatus": exc.code}}, True
        except (URLError, TimeoutError, OSError, ValueError):
            return {"error": {"code": "server-unavailable", "outcome": "unknown" if body else "unavailable",
                              "message": "For an uncertain command, query corevo_operation with the original key. Any resend must use the entire original command unchanged; never create a new retry key."}}, True


def validate(name, arguments):
    if name not in BY_NAME or not isinstance(arguments, dict):
        raise ValueError("Unknown tool or invalid arguments")
    spec = BY_NAME[name]["inputSchema"]
    if set(arguments) - set(spec["properties"]) or not set(spec["required"]).issubset(arguments):
        raise ValueError("Unexpected or missing arguments")
    for key, value in arguments.items():
        field = spec["properties"][key]
        if field["type"] == "boolean":
            if type(value) is not bool:
                raise ValueError("Expected boolean")
        elif field["type"] == "integer":
            if type(value) is not int or not field["minimum"] <= value <= field["maximum"]:
                raise ValueError("Invalid integer")
        elif (not isinstance(value, str) or len(value) < field.get("minLength", 1)
              or len(value) > field.get("maxLength", 256)
              or ("enum" in field and value not in field["enum"])
              or ("pattern" in field and not re.fullmatch(field["pattern"], value))
              or any(ord(ch) < 32 for ch in value)):
            raise ValueError("Invalid argument")


class Bridge:
    def __init__(self, client):
        self.client, self.initialized = client, False

    def call_tool(self, name, args):
        validate(name, args)
        reads = {"corevo_tv_status": "tv/state", "corevo_apps": "tv/state",
                 "corevo_profile": "profile", "corevo_media_status": "media/config"}
        if name in reads:
            data, failed = self.client.call(reads[name])
            if name == "corevo_apps" and not failed:
                data = {key: data.get(key) for key in ("connected", "model", "revision", "apps")}
        elif name == "corevo_operation":
            data, failed = self.client.call("tv/operations/by-key/" + args["idempotency_key"])
        elif name in {"corevo_control_acquire", "corevo_control_release"}:
            body = {"action": "acquire" if name.endswith("acquire") else "release"}
            if args.get("takeover"):
                body["takeover"] = True
            data, failed = self.client.call("tv/lease", body)
        else:
            body = {"action": "key" if name == "corevo_key" else "launch",
                    "expectedRevision": args["expected_revision"], "idempotencyKey": args["idempotency_key"]}
            if name == "corevo_tv_setting_set":
                body.update(action="setting", setting=args["setting"], expected=args["expected"], value=args["value"])
            else:
                body["key" if name == "corevo_key" else "appId"] = args.get("key", args.get("app_id"))
            data, failed = self.client.call("tv/command", body)
            # Transport success does not imply the physical action succeeded.
            # Keep the server's durable receipt so uncertainty can be resolved.
            failed = failed or data.get("status") in {"rejected", "outcome_unknown", "pending"}
        return {"content": [{"type": "text", "text": json.dumps(data, ensure_ascii=False)}],
                "structuredContent": data, "isError": failed}

    def handle(self, message):
        if (not isinstance(message, dict) or message.get("jsonrpc") != "2.0"
                or not isinstance(message.get("method"), str)):
            return {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Invalid request"}}
        if "id" not in message:
            return None
        request_id = message["id"]
        if type(request_id) not in {int, str}:
            return {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Invalid request id"}}
        response = {"jsonrpc": "2.0", "id": request_id}
        method, params = message["method"], message.get("params", {})
        try:
            if not isinstance(params, dict):
                raise ValueError("Invalid parameters")
            if method == "initialize":
                self.initialized = True
                requested = params.get("protocolVersion")
                version = requested if requested in {"2024-11-05", "2025-03-26", PROTOCOL} else PROTOCOL
                response["result"] = {"protocolVersion": version, "capabilities": {"tools": {}},
                                      "serverInfo": {"name": "corevo-home", "version": "3.0.0-rc.1"},
                                      "instructions": "Corevo validates the household role and TV revision before sending commands. No shell, files or admin tools are exposed."}
            elif method == "ping":
                response["result"] = {}
            elif not self.initialized:
                raise ValueError("Initialize the MCP session first")
            elif method == "tools/list":
                response["result"] = {"tools": TOOLS}
            elif method == "tools/call":
                response["result"] = self.call_tool(params.get("name"), params.get("arguments", {}))
            else:
                response["error"] = {"code": -32601, "message": "Method not found"}
        except (ValueError, TypeError):
            response["error"] = {"code": -32602, "message": "Invalid or unsupported parameters"}
        return response


def main():
    try:
        token_file = Path(os.environ["COREVO_MCP_TOKEN_FILE"])
        if token_file.is_symlink() or not token_file.is_file() or token_file.stat().st_size > 512:
            raise ValueError("Invalid token file")
        client = Client(os.environ["COREVO_SERVER_URL"], token_file.read_text().strip())
    except (KeyError, OSError, ValueError):
        print("Configure COREVO_SERVER_URL and COREVO_MCP_TOKEN_FILE with an individually revocable account token.", file=sys.stderr)
        return 2
    bridge = Bridge(client)
    while True:
        raw = sys.stdin.buffer.readline(65537)
        if not raw:
            break
        if len(raw) > 65536:
            print("MCP request exceeds 64 KiB", file=sys.stderr)
            return 2
        try:
            response = bridge.handle(json.loads(raw))
        except (ValueError, UnicodeError):
            response = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}}
        if response is not None:
            try:
                print(json.dumps(response, ensure_ascii=False, separators=(",", ":")), flush=True)
            except BrokenPipeError:
                break
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
