"""Application entry point; HTTPS terminates at the configured private proxy."""
import logging
from aiohttp import web
from .app import create_app
from .config import Config


def main():
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
    config = Config.from_env()
    # aiohttp access logs include paths. Disable them so one-time links and identifiers
    # never accidentally become logs; the API uses POST bodies for secrets anyway.
    web.run_app(create_app(config), host=config.bind, port=config.port, access_log=None, print=None)


if __name__ == "__main__":
    main()
