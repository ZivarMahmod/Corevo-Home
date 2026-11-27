"""Create separate, private local settings for the Docker installation."""
import argparse
import ipaddress
import os
import re
import secrets
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]


def origin(value):
    parsed = urlsplit(value)
    if (parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username
            or parsed.password or parsed.path not in {"", "/"} or parsed.query or parsed.fragment
            or any(c in value for c in "\r\n$#\"'\\")):
        raise ValueError("Origin must be an http(s) address without credentials, path or query")
    port = parsed.port
    host = parsed.hostname
    host = f"[{ipaddress.IPv6Address(host).compressed}]" if ":" in host else host.encode("idna").decode("ascii").lower()
    suffix = f":{port}" if port is not None and port != {"http": 80, "https": 443}[parsed.scheme] else ""
    return f"{parsed.scheme}://{host}{suffix}"


def configure(destination, external_origin, bind, uid=None, gid=None, port=None, *,
              environment="stable", project_name=None, revision="local", state_directory=None,
              dev_port=9081, preview_port=9082):
    destination = Path(destination).absolute()
    if environment not in {"stable", "development"}:
        raise ValueError("Environment must be stable or development")
    project_name = project_name or ("corevo-tv" if environment == "stable" else "corevo-tv-dev")
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,62}", project_name):
        raise ValueError("Project name must be a lowercase Compose name, maximum 63 characters")
    if revision != "local" and not re.fullmatch(r"[a-f0-9]{40}|[a-f0-9]{64}", revision):
        raise ValueError("Revision must be a full lowercase Git commit hash, or local for unversioned development")
    explicit_origin_port = urlsplit(external_origin).port
    external_origin = origin(external_origin)
    address = ipaddress.ip_address(bind)
    # Compose short-form ports require brackets around a host IPv6 address.
    bind = f"[{address.compressed}]" if address.version == 6 else address.compressed
    port = explicit_origin_port if port is None else port
    port = (9080 if environment == "stable" else dev_port) if port is None else port
    if type(port) is not int or not 1 <= port <= 65535:
        raise ValueError("Published port must be an integer from 1 to 65535")
    if environment == "development":
        parsed = urlsplit(external_origin)
        if parsed.scheme != "http" or parsed.hostname not in {"127.0.0.1", "localhost"}:
            raise ValueError("Development origin must be HTTP on 127.0.0.1 or localhost")
        dev_port = port
        if (parsed.port or 80) != dev_port:
            raise ValueError("Development origin port must match its published port")
    if any(type(value) is not int or not 1 <= value <= 65535 for value in (dev_port, preview_port)):
        raise ValueError("Development and preview ports must be integers from 1 to 65535")
    if dev_port == preview_port:
        raise ValueError("Development and preview need separate ports")
    dev_origin = external_origin if environment == "development" else f"http://127.0.0.1:{dev_port}"
    env_file = destination / (".env" if environment == "stable" else ".env.dev")
    if env_file.exists():
        raise FileExistsError(f"{env_file.name} already exists; edit it deliberately instead of replacing credentials")
    other_env = destination / (".env.dev" if environment == "stable" else ".env")
    if other_env.is_file():
        other = dict(line.split("=", 1) for line in other_env.read_text().splitlines() if "=" in line)
        if other.get("COREVO_PROJECT_NAME") == project_name:
            raise ValueError("Stable and development must use different Compose project names")
    private = Path(state_directory) if state_directory is not None else destination / ".corevo"
    if not private.is_absolute():
        private = destination / private
    private = private.absolute()
    if not re.fullmatch(r"[A-Za-z0-9/_.-]+", str(private)) or private == Path("/"):
        raise ValueError("State directory must be a dedicated Linux path without spaces or environment substitutions")
    if private.is_symlink():
        raise ValueError("State directory must not be a symlink")
    private.mkdir(mode=0o700, parents=True, exist_ok=True)
    secret_dir = private / "secrets"
    if secret_dir.is_symlink():
        raise ValueError("Secret directory must not be a symlink")
    secret_dir.mkdir(mode=0o700, exist_ok=True)
    for name in ("stable", "development", "media"):
        path = private / name
        if path.is_symlink():
            raise ValueError("Data directory must not be a symlink")
        path.mkdir(mode=0o700, exist_ok=True)
    for name in ("bootstrap-stable", "bootstrap-development"):
        path = secret_dir / name
        if path.is_symlink() or (path.exists() and not path.is_file()):
            raise ValueError("Secret must be a regular file")
        if not path.exists():
            descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(descriptor, "w") as out:
                out.write(secrets.token_urlsafe(36) + "\n")
    for name in ("vetro-token", "media-source"):
        path = secret_dir / name
        if path.is_symlink() or (path.exists() and not path.is_file()):
            raise ValueError("Secret must be a regular file")
        if not path.exists():
            descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            os.close(descriptor)
    # Match host ownership for bind-mounted data and secret files. Docker never
    # needs the daemon socket or a privileged container for this application.
    uid = (os.getuid() if hasattr(os, "getuid") else 1000) if uid is None else uid
    gid = (os.getgid() if hasattr(os, "getgid") else 1000) if gid is None else gid
    values = [f"COREVO_PROJECT_NAME={project_name}",
              f"COMPOSE_PROFILES={'stable' if environment == 'stable' else 'dev'}",
              f"COREVO_BUILD_REVISION={revision}", f"COREVO_STATE_ROOT={private}",
              f"COREVO_ORIGIN={external_origin}", f"COREVO_BIND={bind}",
              f"COREVO_PORT={port}", f"COREVO_DEV_PORT={dev_port}", f"COREVO_DEV_ORIGIN={dev_origin}",
              f"COREVO_PREVIEW_PORT={preview_port}",
              f"COREVO_UID={uid}", f"COREVO_GID={gid}",
              "COREVO_VETRO_URL=", "COREVO_TV_FINGERPRINT=", "COREVO_TV_MODEL="]
    descriptor = os.open(env_file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, "w") as out:
        out.write("\n".join(values) + "\n")
    return env_file


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin", help="Stable LAN/proxy origin; development defaults to its loopback port")
    parser.add_argument("--bind", default="127.0.0.1", help="Host LAN/VPN IP, or loopback for a reverse proxy")
    parser.add_argument("--port", type=int, help="Published Docker port; defaults to an explicit origin port or 9080. Override for a reverse proxy.")
    parser.add_argument("--directory", type=Path, default=ROOT)
    parser.add_argument("--environment", choices=("stable", "development"), default="stable")
    parser.add_argument("--project-name", help="Dedicated Compose project; defaults to corevo-tv or corevo-tv-dev")
    parser.add_argument("--revision", default="local", help="Full reviewed Git commit for deployment; local is an unversioned developer build")
    parser.add_argument("--state-directory", type=Path, help="Dedicated data directory, optionally outside the Git checkout")
    parser.add_argument("--dev-port", type=int, default=9081)
    parser.add_argument("--preview-port", type=int, default=9082)
    args = parser.parse_args()
    try:
        external_origin = args.origin or ("http://localhost:9080" if args.environment == "stable"
                                         else f"http://127.0.0.1:{args.port or args.dev_port}")
        path = configure(args.directory, external_origin, args.bind, port=args.port,
                         environment=args.environment, project_name=args.project_name,
                         revision=args.revision, state_directory=args.state_directory,
                         dev_port=args.dev_port, preview_port=args.preview_port)
    except (ValueError, OSError) as exc:
        parser.exit(2, str(exc) + "\n")
    print(f"Configuration created: {path.name}.")
    print(f"Start only this environment: docker compose --env-file {path.name} up -d --build")
    print("The dedicated state directory contains separate stable/development data and bootstrap files.")
    if args.revision == "local":
        print("Build revision is local: this is not a commit-verified release. Use --revision with the reviewed Git commit for deployment.")


if __name__ == "__main__":
    main()
