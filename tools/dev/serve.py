"""Static dev server for Lexicon Realms on http://127.0.0.1:8790 (no caching, correct JS module MIME type).

    python tools/dev/serve.py [--port 8790] [--root <dir>] [--idle-minutes 60]

Serves the repo root (or --root, e.g. the built site from tools/build/build_site.mjs). Bound to 127.0.0.1 only.

Shuts itself down after --idle-minutes with no requests (default 60; 0 = never). Lane agents and qa scripts used to
leave these running for days (53 stale servers by 2026-11-30, some still answering on shared ports with old code).
"""
import argparse
import functools
import http.server
import os
import threading
import time

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
_last_request = time.monotonic()


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json'}

    def handle_one_request(self):
        global _last_request
        _last_request = time.monotonic()
        super().handle_one_request()

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, fmt, *args):
        pass


def _idle_watch(srv, idle_s):
    while True:
        time.sleep(min(30.0, max(0.5, idle_s / 4)))
        if time.monotonic() - _last_request >= idle_s:
            print(f'idle {idle_s / 60:g} min with no requests, shutting down', flush=True)
            srv.shutdown()
            return


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=8790)
    ap.add_argument('--root', default=ROOT)
    ap.add_argument('--idle-minutes', type=float, default=60.0,
                    help='exit after this many minutes with no requests (0 = run until killed)')
    a = ap.parse_args()
    root = os.path.abspath(a.root)
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', a.port), functools.partial(Handler, directory=root))
    print(f'serving {root} on http://127.0.0.1:{a.port}', flush=True)
    if a.idle_minutes > 0:
        threading.Thread(target=_idle_watch, args=(srv, a.idle_minutes * 60), daemon=True).start()
    try:
        srv.serve_forever()
    finally:
        srv.server_close()


if __name__ == '__main__':
    main()
