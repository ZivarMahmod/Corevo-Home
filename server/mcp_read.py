"""Authenticated, stateless Streamable HTTP MCP for household observation and owner control."""
import json
import os
import re

from aiohttp import web
from corevo_mcp.__main__ import BY_NAME, definition, validate
from .adapter import AdapterError, VetroAdapter

PROTOCOL = "2025-06-18"
VERSIONS = {PROTOCOL, "2025-03-26"}
EMPTY = {"type": "object", "properties": {}, "additionalProperties": False}


def tool(name, title, description, schema=EMPTY):
    return {"name": name, "title": title, "description": description, "inputSchema": schema,
            "annotations": {"readOnlyHint": True, "destructiveHint": False,
                            "idempotentHint": True, "openWorldHint": False}}


TOOLS = [
    tool("corevo_service_status", "Corevo TV service", "Read application, environment and declared build identity; no host or shell access."),
    tool("corevo_tv_status", "Shared television", "Read the configured television's actual status, capabilities and control ownership."),
    tool("corevo_apps", "Television apps", "Read the configured television's actual application inventory."),
    tool("corevo_tv_diagnostics", "TV and installation relay", "Read live Samsung identity, developer mode and TV-Store relay status."),
    tool("corevo_tv_settings", "TV settings", "Read TV settings, their supported ranges and the current network configuration."),
    tool("corevo_tv_resources", "TV resources", "Read TV uptime, CPU, memory, storage and interface counters with sample times."),
    tool("corevo_media_status", "Configured video", "Read configured HLS availability; does not assert Samsung screen capture."),
    tool("corevo_profile", "Personal view", "Read only the token owner's preferences; never another person's profile."),
    tool("corevo_operation", "Own command receipt", "Look up an existing operation belonging to the token owner. Never dispatch or replay it.",
         {"type": "object", "properties": {"idempotency_key": {"type": "string", "minLength": 12, "maxLength": 96,
          "pattern": "^[A-Za-z0-9_.:-]{12,96}$"}}, "required": ["idempotency_key"], "additionalProperties": False}),
]
NAMES = {item["name"] for item in TOOLS}
CONTROL_NAMES = ("corevo_control_acquire", "corevo_control_release", "corevo_key", "corevo_launch",
                 "corevo_tv_setting_set")
CONTROL_TOOLS = [BY_NAME[name] for name in CONTROL_NAMES]
INSTALL_JOB = definition(
    "corevo_tv_install_job", "Request installation of a package from a current signed catalog snapshot. Approval in Corevo TV is a separate step.",
    {"file": {"type": "string", "maxLength": 172},
     "snapshot": {"type": "string", "maxLength": 96},
     "request_key": {"type": "string", "pattern": "^[a-f0-9]{32}$"}},
    ["file", "snapshot", "request_key"], write=True)
INSTALL_STATUS = definition(
    "corevo_tv_install_status", "Read your installation job status by its returned job ID.",
    {"job_id": {"type": "string", "pattern": "^[a-f0-9]{32}$"}}, ["job_id"])
DEVICE_READS = {"corevo_tv_diagnostics": "diagnostics", "corevo_tv_settings": "settings",
                "corevo_tv_resources": "resources"}


def rpc_error(request_id, code, message, status=200):
    return web.json_response({"jsonrpc": "2.0", "id": request_id,
                              "error": {"code": code, "message": message}}, status=status)


def build_identity(version, environment, control=False):
    declared = os.environ.get("COREVO_BUILD_REVISION", "")
    revision = declared if re.fullmatch(r"[a-f0-9]{40,64}", declared) else None
    return {"service": "corevo-tv", "version": version, "environment": environment,
            "declaredBuildRevision": revision, "buildIdentityVerifiedOnHost": False,
            "mcp": {"transport": "streamable-http", "protocol": PROTOCOL, "readOnly": not control},
            "physicalTVControlThroughThisEndpoint": control}


def handler(api, version, parse_json, api_error, community):
    async def endpoint(request):
        auth = api.require(request, scope="read")
        if auth["kind"] != "token":
            raise api_error("mcp-token-required", "MCP kräver en egen åtkomstnyckel med läsrättighet.", 403)
        control = (api.config.environment == "stable" and auth["user"]["role"] == "owner"
                   and "control" in auth["scopes"])
        install_name = INSTALL_JOB["name"]
        status_name = INSTALL_STATUS["name"]
        install_enabled = control and community.tools is not None
        supplied_origin = request.headers.get("Origin")
        if supplied_origin is not None and supplied_origin != api.config.origin:
            raise api_error("origin-denied", "Begäran kommer från fel ursprung.", 403)
        protocol = request.headers.get("MCP-Protocol-Version")
        if protocol is not None and protocol not in VERSIONS:
            return rpc_error(None, -32600, "Unsupported MCP protocol version", 400)
        if request.method != "POST":
            # Streamable HTTP permits 405 when no server-initiated SSE exists.
            return web.Response(status=405, headers={"Allow": "POST"})
        accepts = {part.split(";", 1)[0].strip() for part in request.headers.get("Accept", "").split(",")}
        if not {"application/json", "text/event-stream"}.issubset(accepts):
            return rpc_error(None, -32600, "Accept application/json and text/event-stream", 406)
        if request.content_type != "application/json":
            return rpc_error(None, -32600, "Content-Type must be application/json", 415)
        raw = await request.read()
        if len(raw) > 16384:
            return rpc_error(None, -32600, "Message too large", 413)
        try:
            message = parse_json(raw.decode("utf-8"))
        except (ValueError, UnicodeDecodeError, RecursionError):
            return rpc_error(None, -32700, "Invalid JSON", 400)
        if not isinstance(message, dict) or message.get("jsonrpc") != "2.0" or set(message) - {"jsonrpc", "id", "method", "params"}:
            return rpc_error(None, -32600, "Invalid JSON-RPC request", 400)
        request_id, method = message.get("id"), message.get("method")
        if "id" in message and not (type(request_id) is int or isinstance(request_id, str) and 0 < len(request_id) <= 128):
            return rpc_error(None, -32600, "Invalid request identifier", 400)
        params = message.get("params", {})
        if not isinstance(params, dict) or not isinstance(method, str):
            return rpc_error(request_id, -32602, "Invalid parameters", 400)
        # MCP reserves request-level _meta for progress/tracing metadata. It is
        # transport metadata, never an argument or authority for a read tool.
        if "_meta" in params and not isinstance(params["_meta"], dict):
            return rpc_error(request_id, -32602, "Invalid request metadata", 400)
        params = {key: value for key, value in params.items() if key != "_meta"}
        if "id" not in message:
            if method in {"notifications/initialized", "notifications/cancelled"}:
                return web.Response(status=202)
            return rpc_error(None, -32600, "Unsupported notification", 400)
        if method == "initialize":
            offered = params.get("protocolVersion")
            value = {"protocolVersion": offered if isinstance(offered, str) and offered in VERSIONS else PROTOCOL,
                     "capabilities": {"tools": {"listChanged": False}},
                     "serverInfo": {"name": "corevo-tv", "version": version},
                     "instructions": "Use TV state to check the active app, available controls and current revision."}
        elif method == "ping":
            if params:
                return rpc_error(request_id, -32602, "ping takes no parameters")
            value = {}
        elif method == "tools/list":
            if params:
                return rpc_error(request_id, -32602, "This fixed tool list has no cursor")
            value = {"tools": TOOLS + CONTROL_TOOLS if control else TOOLS}
            if install_enabled:
                value["tools"].extend((INSTALL_JOB, INSTALL_STATUS))
        elif method == "tools/call":
            name, arguments = params.get("name"), params.get("arguments", {})
            if set(params) - {"name", "arguments"} or not isinstance(name, str) or not isinstance(arguments, dict):
                return rpc_error(request_id, -32602, "Unknown tool or invalid arguments")
            if name in CONTROL_NAMES and control:
                try:
                    validate(name, arguments)
                except ValueError as error:
                    return rpc_error(request_id, -32602, str(error))
            elif name == install_name and install_enabled:
                if (set(arguments) != {"file", "snapshot", "request_key"} or
                        any(not isinstance(arguments[key], str) or not 1 <= len(arguments[key]) <= size
                            for key, size in (("file", 172), ("snapshot", 96), ("request_key", 32))) or
                        not re.fullmatch(r"[a-f0-9]{32}", arguments["request_key"])):
                    return rpc_error(request_id, -32602, "Invalid installation request")
            elif name == status_name and install_enabled:
                job_id = arguments.get("job_id")
                if set(arguments) != {"job_id"} or not isinstance(job_id, str) or not re.fullmatch(r"[a-f0-9]{32}", job_id):
                    return rpc_error(request_id, -32602, "Invalid installation job ID")
            elif name not in NAMES:
                return rpc_error(request_id, -32602, "Unknown read tool or invalid arguments")
            elif name == "corevo_operation":
                key = arguments.get("idempotency_key")
                if set(arguments) != {"idempotency_key"} or not isinstance(key, str) or not re.fullmatch(r"[A-Za-z0-9_.:-]{12,96}", key):
                    return rpc_error(request_id, -32602, "Invalid operation key")
            elif arguments:
                return rpc_error(request_id, -32602, "This tool takes no arguments")
            try:
                failed = False
                if name == "corevo_service_status":
                    api.store.one("SELECT 1")
                    data = build_identity(version, api.config.environment, control)
                elif name in {"corevo_tv_status", "corevo_apps"}:
                    response = await api.tv_state(request)
                    data = json.loads(response.text)
                    if name == "corevo_apps":
                        data = {key: data[key] for key in ("connected", "apps", "revision", "observationSource",
                                                           "observedAt", "freshness", "reason") if key in data}
                elif name in DEVICE_READS:
                    if not isinstance(api.adapter, VetroAdapter):
                        raise api_error("tv-not-configured", "Ingen fysisk TV är konfigurerad.", 503)
                    try:
                        data = await getattr(api.adapter, DEVICE_READS[name])()
                    except AdapterError as error:
                        raise api_error(error.code, "TV:n kunde inte lämna de begärda uppgifterna.", 503) from error
                elif name == "corevo_media_status":
                    data = json.loads((await api.media_config(request)).text)
                elif name == "corevo_profile":
                    # The HTTP transport uses POST, but the tool is explicitly
                    # the same read as GET /profile; never call profile PUT.
                    row = api.store.one("SELECT revision,preferences FROM profiles WHERE user_id=?", (auth["user"]["id"],))
                    data = {"revision": str(row["revision"]), "preferences": json.loads(row["preferences"])}
                elif name == install_name:
                    response = await community.request_job(request, {"file": arguments["file"], "snapshot": arguments["snapshot"],
                                                                     "requestKey": arguments["request_key"]})
                    data = json.loads(response.text)
                elif name == status_name:
                    data = community.job_status(request, job_id)
                elif name in CONTROL_NAMES:
                    if name in {"corevo_control_acquire", "corevo_control_release"}:
                        action = "acquire" if name.endswith("acquire") else "release"
                        response = await api.tv_lease(request, {"action": action, **arguments}, owner_only=True)
                    else:
                        command = {"expectedRevision": arguments["expected_revision"],
                                   "idempotencyKey": arguments["idempotency_key"]}
                        if name == "corevo_key":
                            command.update(action="key", key=arguments["key"])
                        elif name == "corevo_launch":
                            command.update(action="launch", appId=arguments["app_id"])
                        else:
                            command.update(action="setting", setting=arguments["setting"],
                                           expected=arguments["expected"], value=arguments["value"])
                        response = await api.tv_command(request, command, owner_only=True)
                    data = json.loads(response.text)
                    failed = data.get("status") in {"rejected", "outcome_unknown", "pending"}
                else:
                    row = api.store.one("SELECT result FROM operations WHERE user_id=? AND request_key=?",
                                        (auth["user"]["id"], key))
                    if row is None:
                        raise api_error("operation-not-found", "Operationen finns inte.", 404)
                    data = json.loads(row["result"])
                value = {"content": [{"type": "text", "text": json.dumps(data, ensure_ascii=False)}],
                         "structuredContent": data, "isError": failed}
            except api_error as error:
                data = {"error": {"code": error.code, "message": error.message}}
                value = {"content": [{"type": "text", "text": json.dumps(data, ensure_ascii=False)}],
                         "structuredContent": data, "isError": True}
            # A revoked credential must not receive a late read result.
            if not api.authenticate(request):
                raise api_error("authentication-required", "Åtkomsten har återkallats.", 401)
        else:
            return rpc_error(request_id, -32601, "Method not found")
        return web.json_response({"jsonrpc": "2.0", "id": request_id, "result": value})
    return endpoint
