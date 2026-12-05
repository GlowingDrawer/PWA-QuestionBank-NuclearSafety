"""Serve the PWA on the local network so a phone on the same Wi-Fi can open it.

Note: browsers allow Service Worker (offline PWA) on localhost and HTTPS.
For iOS/Android over LAN HTTP, you can either:
  1) Host app/ on GitHub Pages / Cloudflare Pages / Vercel (free HTTPS, full PWA), OR
  2) Copy dist/核安全题库.html directly to your phone and open it in browser (100% offline, no server).
"""
from __future__ import annotations

import functools
import http.server
import pathlib
import socket
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = ROOT / "app"


def local_ip() -> str:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"


def main() -> None:
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(APP))
    server = http.server.ThreadingHTTPServer(("0.0.0.0", port), handler)
    ip = local_ip()
    print(f"Serving {APP}")
    print(f"  本机访问 : http://127.0.0.1:{port}/")
    print(f"  手机同网 : http://{ip}:{port}/")
    print("按 Ctrl+C 停止服务")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
