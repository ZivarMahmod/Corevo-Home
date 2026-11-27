"""Explicit deployment configuration. No discovery or production defaults."""
from dataclasses import dataclass, field
import ipaddress
import os
from pathlib import Path
import re
from urllib.parse import urlsplit


def origin(value: str) -> str:
    parsed = urlsplit(value)
    if (parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username
            or parsed.password or parsed.path not in {"", "/"} or parsed.query or parsed.fragment):
        raise ValueError("COREVO_ORIGIN must be one exact HTTP(S) origin")
    try:
        port = parsed.port
    except ValueError:
        raise ValueError("Invalid origin port") from None
    host = parsed.hostname
    host = f"[{ipaddress.IPv6Address(host).compressed}]" if ":" in host else host.encode("idna").decode("ascii").lower()
    suffix = f":{port}" if port is not None and port != {"http": 80, "https": 443}[parsed.scheme] else ""
    return f"{parsed.scheme}://{host}{suffix}"


def secret_from_env(name: str) -> str:
    direct = os.environ.get(name, "")
    filename = os.environ.get(name + "_FILE", "")
    if direct and filename:
        raise ValueError(f"Choose {name} or {name}_FILE, not both")
    if not filename:
        return direct
    path = Path(filename)
    if path.is_symlink() or not path.is_file() or path.stat().st_size > 4096:
        raise ValueError(f"Invalid secret file for {name}")
    return path.read_text(encoding="utf-8").strip()


@dataclass
class Config:
    data_dir: Path
    origin: str = "http://127.0.0.1:18888"
    environment: str = "development"
    web_dir: Path = field(default_factory=lambda: Path(__file__).resolve().parent.parent / "web")
    bootstrap_token: str = field(default="", repr=False)
    vetro_url: str = ""
    vetro_token: str = field(default="", repr=False)
    tv_fingerprint: str = ""
    tv_model: str = ""
    native_port: int = 8001
    hls_dir: Path | None = None
    hls_max_age_seconds: int = 30
    media_label: str = "Konfigurerad videokälla"
    preview_url: str = ""
    session_seconds: int = 43200
    lease_seconds: int = 120
    bind: str = "127.0.0.1"
    port: int = 18888
    community_tv_origin: str = ""
    dirigera_file: Path | None = None
    home_tv_read_key: str = field(default="", repr=False)

    def validate(self):
        self.origin = origin(self.origin)
        if self.community_tv_origin:
            self.community_tv_origin = origin(self.community_tv_origin)
            if not self.community_tv_origin.startswith("https://"):
                raise ValueError("COREVO_COMMUNITY_TV_ORIGIN requires HTTPS")
        if self.dirigera_file is not None:
            self.dirigera_file = Path(self.dirigera_file).absolute()
        if self.home_tv_read_key and not re.fullmatch(r"[A-Za-z0-9_-]{32,128}", self.home_tv_read_key):
            raise ValueError("Invalid Home light read credential")
        if self.environment == "development" and (self.dirigera_file or self.home_tv_read_key):
            raise ValueError("Development must not carry physical hub credentials")
        self.data_dir = Path(self.data_dir).absolute()
        self.web_dir = Path(self.web_dir).absolute()
        if self.environment not in {"stable", "development"}:
            raise ValueError("COREVO_ENV must be stable or development")
        if self.bootstrap_token and not re.fullmatch(r"[A-Za-z0-9_-]{32,256}", self.bootstrap_token):
            raise ValueError("Bootstrap secret must contain 32–256 URL-safe random characters")
        if self.environment == "development" and any((self.vetro_url, self.vetro_token, self.tv_fingerprint)):
            raise ValueError("Development must not be configured with physical TV credentials")
        if any((self.vetro_url, self.vetro_token, self.tv_fingerprint)):
            if not all((self.vetro_url, self.vetro_token, self.tv_fingerprint)):
                raise ValueError("TV URL, paired credential and fingerprint must be configured together")
            self.vetro_url = origin(self.vetro_url)
            parsed = urlsplit(self.vetro_url)
            try:
                address = ipaddress.IPv4Address(parsed.hostname)
            except ValueError:
                raise ValueError("Vetro target must be a fixed private IPv4 address") from None
            if not address.is_private or address.is_loopback or address.is_link_local or address.is_unspecified or address.is_multicast:
                raise ValueError("Vetro target must be a fixed private LAN address")
            if not re.fullmatch(r"[a-fA-F0-9]{64}", self.vetro_token):
                raise ValueError("Invalid paired Vetro credential")
            if not re.fullmatch(r"[a-f0-9]{64}", self.tv_fingerprint):
                raise ValueError("TV fingerprint must be lowercase SHA-256")
        if self.hls_dir is not None:
            self.hls_dir = Path(self.hls_dir).absolute()
        if self.preview_url:
            self.preview_url = origin(self.preview_url)
            if self.preview_url == self.origin:
                raise ValueError("Home preview must use a separate, unauthenticated origin")
        if not 60 <= self.session_seconds <= 2592000 or not 15 <= self.lease_seconds <= 300:
            raise ValueError("Invalid session or control lease lifetime")
        if not 1 <= self.port <= 65535 or not 1 <= self.native_port <= 65535:
            raise ValueError("Invalid port")
        if not 10 <= self.hls_max_age_seconds <= 600:
            raise ValueError("HLS freshness limit must be 10–600 seconds")
        return self

    @classmethod
    def from_env(cls):
        return cls(
            dirigera_file=Path(os.environ["COREVO_DIRIGERA_FILE"]) if os.environ.get("COREVO_DIRIGERA_FILE") else None,
            home_tv_read_key=secret_from_env("COREVO_HOME_TV_READ_KEY"),
            data_dir=Path(os.environ.get("COREVO_DATA_DIR", "./var/corevo-development")),
            origin=os.environ.get("COREVO_ORIGIN", "http://127.0.0.1:18888"),
            community_tv_origin=os.environ.get("COREVO_COMMUNITY_TV_ORIGIN", ""),
            environment=os.environ.get("COREVO_ENV", "development"),
            web_dir=Path(os.environ.get("COREVO_WEB_DIR", str(Path(__file__).resolve().parent.parent / "web"))),
            bootstrap_token=secret_from_env("COREVO_BOOTSTRAP_TOKEN"),
            vetro_url=os.environ.get("COREVO_VETRO_URL", ""),
            vetro_token=secret_from_env("COREVO_VETRO_TOKEN"),
            tv_fingerprint=os.environ.get("COREVO_TV_FINGERPRINT", ""),
            tv_model=os.environ.get("COREVO_TV_MODEL", ""),
            native_port=int(os.environ.get("COREVO_TV_NATIVE_PORT", "8001")),
            hls_dir=Path(os.environ["COREVO_HLS_DIR"]) if os.environ.get("COREVO_HLS_DIR") else None,
            hls_max_age_seconds=int(os.environ.get("COREVO_HLS_MAX_AGE_SECONDS", "30")),
            media_label=os.environ.get("COREVO_MEDIA_LABEL", "Konfigurerad videokälla")[:120],
            preview_url=os.environ.get("COREVO_PREVIEW_URL", ""),
            session_seconds=int(os.environ.get("COREVO_SESSION_SECONDS", "43200")),
            lease_seconds=int(os.environ.get("COREVO_LEASE_SECONDS", "120")),
            bind=os.environ.get("COREVO_BIND", "127.0.0.1"),
            port=int(os.environ.get("COREVO_PORT", "18888")),
        ).validate()
