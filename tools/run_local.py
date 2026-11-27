"""Start an isolated local development server, optionally with labelled catalog fixtures."""
import argparse
import os
from pathlib import Path
import secrets

from aiohttp import web
from server.app import create_app
from server.config import Config
from server.adapter import DisconnectedAdapter

ROOT = Path(__file__).resolve().parents[1]


class CatalogPreview(DisconnectedAdapter):
    async def state(self):
        value = await super().state()
        value["apps"] = [{"id": "preview.film", "name": "Testvy · Film"},
                         {"id": "preview.music", "name": "Testvy · Musik"},
                         {"id": "preview.browser", "name": "Testvy · Webbläsare"}]
        value["reason"] = "development-catalog-fixture"
        return value


def configuration(directory, port):
    directory = Path(directory).absolute()
    directory.mkdir(parents=True, mode=0o700, exist_ok=True)
    secret_path = directory / "bootstrap-development"
    if not secret_path.exists():
        fd = os.open(secret_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as handle:
            handle.write(secrets.token_urlsafe(36) + "\n")
    if secret_path.is_symlink() or not secret_path.is_file() or secret_path.stat().st_size > 512:
        raise ValueError("Invalid development bootstrap file")
    return Config(data_dir=directory / "data", environment="development", port=port,
                  bind="127.0.0.1", origin=f"http://127.0.0.1:{port}",
                  bootstrap_token=secret_path.read_text().strip(), preview_url="http://127.0.0.1:9082").validate()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--directory", type=Path, default=ROOT / ".corevo/local-development")
    parser.add_argument("--port", type=int, default=9081)
    parser.add_argument("--catalog-fixture", action="store_true", help="Show explicitly named test apps for personal-view design; TV remains disconnected")
    args = parser.parse_args()
    config = configuration(args.directory, args.port)
    print(f"Development: {config.origin}. Physical TV commands are disabled.", flush=True)
    print(f"First owner setup token: {args.directory.absolute() / 'bootstrap-development'}", flush=True)
    web.run_app(create_app(config, adapter=CatalogPreview() if args.catalog_fixture else None),
                host=config.bind, port=config.port, access_log=None, print=None)


if __name__ == "__main__":
    main()
