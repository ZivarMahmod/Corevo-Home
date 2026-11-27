"""Real R5 HTTP/SQLite server with an explicit in-process fake TV; tests only.

The config never reads the operator environment, has no TV URL or credential,
and binds only loopback. No API responses are replaced or intercepted.
"""
import argparse
import asyncio
import json
from pathlib import Path
import signal
import socket
import sys

from aiohttp import web


PROJECT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(PROJECT))

from server.app import create_app
from server.config import Config


BOOTSTRAP = "R5_dom_integration_bootstrap_only_NOT_PRODUCTION"


def announce(value):
    print(json.dumps(value), flush=True)


class FixtureTV:
    def __init__(self):
        self.foreground = "GarageHome.launcher"
        self.revision = 0

    async def state(self):
        return {
            "connected": True,
            "model": "Local DOM integration fixture",
            "foreground": self.foreground,
            "source": "Fixture only",
            "revision": str(self.revision),
            "apps": [
                {"id": "GarageHome.launcher", "name": "Corevo Home"},
                {"id": "Fixture.Video", "name": "Fixture Video"},
                {"id": "Fixture.Music", "name": "Fixture Music"},
            ],
            "capabilities": {
                "keys": ["up", "down", "left", "right", "ok", "back", "home", "vol-up", "vol-down", "mute", "play", "pause"],
                "launch": True, "pointer": False, "text": False, "stream": False,
            },
        }

    async def command(self, command):
        self.revision += 1
        if command["action"] == "launch":
            self.foreground = command["appId"]
        elif command.get("key") == "home":
            self.foreground = "GarageHome.launcher"
        # Observe actual adapter invocation without logging credentials or bodies.
        announce({"event": "command", "action": command["action"], "key": command.get("key"), "appId": command.get("appId")})
        return {"status": "verified" if command["action"] == "launch" else "submitted"}

    async def close(self):
        pass


async def serve(data_dir, port):
    listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    listener.bind(("127.0.0.1", port))
    listener.listen(128)
    listener.setblocking(False)
    actual_port = listener.getsockname()[1]
    origin = f"http://127.0.0.1:{actual_port}"
    config = Config(
        data_dir=data_dir.resolve(), origin=origin, environment="stable",
        web_dir=PROJECT / "web", bootstrap_token=BOOTSTRAP,
        bind="127.0.0.1", port=actual_port,
    )
    app = create_app(config, adapter=FixtureTV())
    runner = web.AppRunner(app, access_log=None)
    stopped = asyncio.Event()
    loop = asyncio.get_running_loop()
    for stop_signal in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(stop_signal, stopped.set)
    try:
        await runner.setup()
        site = web.SockSite(runner, listener)
        await site.start()
        announce({"event": "ready", "origin": origin})
        await stopped.wait()
    finally:
        await runner.cleanup()
        listener.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", type=Path, required=True)
    parser.add_argument("--port", type=int, default=0)
    arguments = parser.parse_args()
    asyncio.run(serve(arguments.data_dir, arguments.port))
