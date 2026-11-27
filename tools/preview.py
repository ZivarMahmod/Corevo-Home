"""Read-only Home preview on its own origin, without accounts or TV authority."""
import argparse
import mimetypes
import json
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
ALLOWED = {".html", ".css", ".js", ".svg", ".png", ".jpg", ".webp", ".woff2", ".ttf"}
CSP = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
       "img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://api.open-meteo.com https://tpsapi.ostgotatrafiken.se https://posroiapi.ostgotatrafiken.se; "
       "media-src 'self' blob:; frame-src 'none'; frame-ancestors 'none'; "
       "base-uri 'none'; form-action 'none'")


def preview_config(root):
    """Use opted-in public data settings, never the local TV/backend authority."""
    config = {"runtime":"vetro-monitor","tvIp":"","place":None,"areaMode":"off","transit":None}
    source = Path(root) / "garage-config.js"
    if source.is_file() and not source.is_symlink():
        try:
            from tools.setup_home import validate
        except ModuleNotFoundError:
            from setup_home import validate
        match = re.fullmatch(r"\s*window\.GARAGE_CONFIG\s*=\s*(\{.*\})\s*;\s*", source.read_text(encoding="utf-8"), re.DOTALL)
        if not match:
            raise ValueError("Generate preview settings with tools/setup_home.py")
        saved = validate(json.loads(match.group(1)))
        for key in ("place", "areaMode", "transit", "timeZone"):
            if key in saved:
                config[key] = saved[key]
    config.update(standalone=True, previewRuntime=False)
    return config


def handler(root, allowed_host):
    root = Path(root).resolve()

    class Preview(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def answer(self, code, body=b"", kind="text/plain; charset=utf-8"):
            self.send_response(code)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Security-Policy", CSP)
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        def do_GET(self):
            if self.headers.get("Host") != allowed_host:
                return self.answer(400, b"Unexpected preview host")
            name = unquote(urlsplit(self.path).path).lstrip("/") or "index.html"
            if name == "healthz":
                info = {"preview":True,"physicalControl":False}
                metadata = root / "build-info.json"
                if metadata.is_file():
                    info["buildId"] = json.loads(metadata.read_text())["buildId"]
                return self.answer(200, json.dumps(info).encode(), "application/json")
            if name == "garage-config.js":
                try:
                    payload = preview_config(root)
                except (ValueError, OSError):
                    return self.answer(400, b"Invalid local settings. Run tools/setup_home.py.")
                return self.answer(200, ("window.GARAGE_CONFIG=" + json.dumps(payload) + ";").encode(), "text/javascript; charset=utf-8")
            candidate = root / name
            # Only launcher assets are public. No source maps, certificates,
            # build scripts, directory listings, symlinks or neighbouring files.
            if (".." in Path(name).parts or "\\" in name or candidate.suffix not in ALLOWED
                    or not candidate.is_file() or any(p.is_symlink() for p in [candidate, *candidate.parents])
                    or not candidate.resolve().is_relative_to(root)
                    or candidate.name in {"build.cjs"}):
                return self.answer(404, b"Preview asset not found")
            body = candidate.read_bytes()
            if name == "index.html" and (root / "preview-platform.js").is_file():
                body = body.replace(b'<script src="app.js"></script>', b'<script src="preview-platform.js"></script><script src="app.js"></script>')
            elif name == "index.html":
                # Existing Home CSS/JS provide the interactive preview. The
                # persistent badge also survives Home's own screen switches.
                badge = (b'<div role="status" style="position:fixed;right:16px;top:8px;z-index:99999;'
                         b'padding:5px 12px;background:#6d3820;color:white;border-radius:8px;font:14px sans-serif;'
                         b'pointer-events:none">EXEMPELAPPAR &middot; valfria datak&auml;llor &middot; ingen TV-styrning</div>')
                body = body.replace(b"</body>", badge + b"</body>")
            return self.answer(200, body, mimetypes.guess_type(name)[0] or "application/octet-stream")

        do_HEAD = do_GET

        def do_POST(self):
            self.close_connection = True
            return self.answer(405, b"This preview cannot change a television or account")

        do_PUT = do_DELETE = do_PATCH = do_POST

    return Preview


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bind", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=9082)
    parser.add_argument("--host", help="Exact browser Host including port")
    parser.add_argument("--root", type=Path, default=ROOT / "Corevo-Home-R2/source/home/launcher")
    args = parser.parse_args()
    host = args.host or f"127.0.0.1:{args.port}"
    with ThreadingHTTPServer((args.bind, args.port), handler(args.root, host)) as server:
        print(f"Home preview: http://{host}/ — no accounts or physical control", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
