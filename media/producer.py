"""Fixed operator-configured media input -> authenticated server HLS directory."""
import argparse
import json
import os
import signal
import subprocess
import threading
import time
from pathlib import Path
from urllib.parse import urlsplit


def read_source(path):
    path = Path(path)
    if path.is_symlink() or not path.is_file() or path.stat().st_size > 4096:
        raise ValueError("Media source file is missing or invalid")
    value = path.read_text(encoding="utf-8").strip()
    parsed = urlsplit(value)
    if (parsed.scheme not in {"https", "http", "rtsp"} or not parsed.hostname
            or any(c in value for c in "\r\n\0") or len(value) > 4000):
        raise ValueError("Configure one real HTTP(S) or RTSP source in the media source file")
    _ = parsed.port
    return value


def command(source, output, ffmpeg="ffmpeg"):
    # No shell, stdin, client-provided arguments or external playlists accepted
    # through an API. URL credentials never enter application logs.
    args = [ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
            "-rw_timeout", "15000000"]
    if source.startswith("rtsp:"):
        args += ["-rtsp_transport", "tcp"]
    args += ["-i", source, "-map", "0:v:0", "-map", "0:a:0?",
             "-vf", "scale=w=1280:h=720:force_original_aspect_ratio=decrease:force_divisible_by=2",
             "-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency",
             "-pix_fmt", "yuv420p", "-profile:v", "main", "-r", "25",
             "-g", "50", "-keyint_min", "50", "-sc_threshold", "0",
             "-c:a", "aac", "-b:a", "128k", "-ac", "2",
             "-f", "hls", "-hls_time", "2", "-hls_list_size", "6",
             "-hls_delete_threshold", "3", "-hls_start_number_source", "epoch", "-hls_flags", "delete_segments+independent_segments+temp_file",
             "-hls_segment_filename", str(Path(output) / "segment-%09d.ts"),
             str(Path(output) / "index.m3u8")]
    return args


def status(directory, state):
    temp = directory / "media-status.tmp"
    temp.write_text(json.dumps({"state": state, "updatedAt": int(time.time()),
                                "source": "operator-configured", "isTVScreenCapture": False}) + "\n")
    temp.replace(directory / "media-status.json")


def stop_encoder(process):
    if process is not None and process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-file", type=Path, default=os.environ.get("COREVO_MEDIA_SOURCE_FILE", "/run/secrets/media-source"))
    parser.add_argument("--output", type=Path, default=os.environ.get("COREVO_HLS_DIR", "/media"))
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    playlist = args.output / "index.m3u8"
    # Invalidate a previous run before reading configuration. An ended playlist
    # is valid VOD to the server and must not survive a failed live-source start.
    playlist.unlink(missing_ok=True)
    stopped = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stopped.set())
    signal.signal(signal.SIGINT, lambda *_: stopped.set())
    backoff = 2
    try:
        source = read_source(args.source_file)
    except (OSError, ValueError):
        status(args.output, "source-not-configured")
        parser.exit(2, "No valid media source configured; no video will be advertised.\n")
    proc = None
    try:
        while not stopped.is_set():
            # This dedicated directory contains only producer-owned segments.
            for file in args.output.iterdir():
                if file.name == "index.m3u8" or file.name.startswith("segment-"):
                    if file.is_file() and not file.is_symlink():
                        file.unlink()
            status(args.output, "starting")
            started = time.monotonic()
            try:
                proc = subprocess.Popen(command(source, args.output), stdin=subprocess.DEVNULL,
                                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            except OSError:
                status(args.output, "encoder-unavailable")
                parser.exit(2, "FFmpeg could not start.\n")
            while proc.poll() is None and not stopped.wait(2):
                live = playlist.is_file() and time.time() - playlist.stat().st_mtime < 15
                status(args.output, "live" if live else "waiting-for-source")
            stop_encoder(proc)
            proc = None
            # FFmpeg can write ENDLIST when it exits. Withdraw it before the
            # retry delay so a stopped source cannot appear available as VOD.
            playlist.unlink(missing_ok=True)
            if stopped.is_set():
                break
            status(args.output, "retrying")
            backoff = 2 if time.monotonic() - started > 60 else min(60, backoff * 2)
            stopped.wait(backoff)
    finally:
        # Cleanup also covers an unexpected local I/O exception. Stop before
        # the final unlink: encoder shutdown may publish one final playlist.
        try:
            stop_encoder(proc)
        finally:
            playlist.unlink(missing_ok=True)
        if stopped.is_set():
            status(args.output, "stopped")


if __name__ == "__main__":
    main()
