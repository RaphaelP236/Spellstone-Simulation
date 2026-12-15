"""Authenticated loopback server for the existing browser simulator."""
import hmac
import json
import mimetypes
import sys
from pathlib import Path
import secrets
import threading
import urllib.parse
import urllib.request
from http import cookies
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from client import ServiceError
from network import opener as https_opener

FORWARDED_ENDPOINTS = {
    "library", "publish", "guild-reload", "guild-clear", "enemies",
    "enemies-clear", "events", "decks-reset", "clash-tracker", "last-connections",
}


class LocalServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, client, public, on_action):
        super().__init__(("127.0.0.1", 0), Handler)
        self.client = client
        self.public = Path(public).resolve()
        self.on_action = on_action
        self.launch_token = secrets.token_urlsafe(32)
        self.session = secrets.token_urlsafe(32)
        self.cookie_name = "family_local_" + secrets.token_hex(8)
        self.origin = "http://127.0.0.1:" + str(self.server_port)
        self.data_lock = threading.Lock()
        self.simulator_data = None

    def launch_url(self):
        self.launch_token = secrets.token_urlsafe(32)
        return self.origin + "/launch?token=" + self.launch_token

    def start(self):
        threading.Thread(target=self.serve_forever, daemon=True).start()

    def data(self, refresh=False):
        with self.data_lock:
            if self.simulator_data is not None and not refresh:
                return self.simulator_data, "official"
            try:
                opener = https_opener()
                request = urllib.request.Request(
                    "https://vuzaldo.github.io/SIMSpellstone/dist/data.min.js",
                    headers={"Cache-Control": "no-cache"},
                )
                with opener.open(request, timeout=20) as response:
                    data = response.read(20_000_001)
                if len(data) > 20_000_000 or b"CARDS" not in data or b"BATTLEGROUNDS" not in data:
                    raise ValueError()
                self.simulator_data = data
                return data, "official"
            except (OSError, ValueError):
                if refresh:
                    raise ServiceError("Could not update simulator data. The existing data is still available.") from None
                return (self.public / "engine/data.js").read_bytes(), "bundled-fallback"


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def send(self, value, status=200, content_type="application/json", headers=None):
        if not isinstance(value, bytes):
            value = json.dumps(value).encode()
        self.send_response(status)
        for key, item in {
            "Content-Type": content_type, "Content-Length": str(len(value)),
            "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY",
            "Cross-Origin-Resource-Policy": "same-origin", **(headers or {}),
        }.items():
            self.send_header(key, item)
        self.end_headers()
        self.wfile.write(value)

    def authorized(self):
        jar = cookies.SimpleCookie()
        try:
            jar.load(self.headers.get("Cookie", ""))
        except cookies.CookieError:
            return False
        value = jar.get(self.server.cookie_name)
        return bool(value and hmac.compare_digest(value.value, self.server.session)
                    and self.server.client.connected())

    def do_GET(self):
        self.handle_request()

    def do_POST(self):
        self.handle_request()

    def handle_request(self):
        try:
            parsed = urllib.parse.urlsplit(self.path)
            host = urllib.parse.urlsplit(self.server.origin).netloc
            if self.headers.get("Host") != host:
                return self.send({"error": "Invalid host."}, 403)
            if self.command == "POST" and self.headers.get("Origin") != self.server.origin:
                return self.send({"error": "Invalid origin."}, 403)
            if parsed.path == "/launch" and self.command == "GET":
                value = urllib.parse.parse_qs(parsed.query).get("token", [""])[0]
                if not value or not self.server.launch_token or not self.server.client.connected():
                    return self.send({"error": "Open the browser from the verified launcher."}, 401)
                if not hmac.compare_digest(value, self.server.launch_token):
                    return self.send({"error": "Invalid launch link."}, 401)
                self.server.launch_token = ""
                return self.send(b"", 303, headers={
                    "Location": "/",
                    "Set-Cookie": self.server.cookie_name + "=" + self.server.session
                    + "; HttpOnly; SameSite=Strict; Path=/",
                })
            if not self.authorized():
                return self.send({"error": "Verify your account in the Family Sim Tool launcher."}, 401)
            if parsed.path.startswith("/api/"):
                return self.api(parsed)
            if self.command != "GET":
                return self.send({"error": "Method not allowed."}, 405)
            path = (self.server.public / urllib.parse.unquote(parsed.path).lstrip("/")).resolve()
            if not path.is_relative_to(self.server.public):
                return self.send({"error": "Not found."}, 404)
            if parsed.path == "/":
                path = self.server.public / "index.html"
            if not path.is_file() or path.suffix not in {".html", ".css", ".js", ".txt", ".json"}:
                return self.send({"error": "Not found."}, 404)
            data = path.read_bytes()
            if path.name == "index.html":
                data = data.replace(b'<body>', b'<body class="local-app">')
                data = data.replace(b'Refreshing also updates your shared active deck. Publishing offence or defence is an explicit choice.',
                                    b'Refreshing updates your local decks only. Use Publish Selected Deck to share a deck on Cloudflare.')
                for script in (b'collector-download.js', b'collector-pairing.js'):
                    data = data.replace(b'<script type="module" src="/' + script + b'"></script>', b'')
                data = data.replace(b"</head>", b'<style>body.local-app #login,body.local-app .saved-account-row,body.local-app #saved-account-status,body.local-app #connect > p{display:none}body.local-app #local-launcher-note{display:block}</style></head>')
            if path.name == "app.js":
                # The web version auto-publishes its active deck on connection. Local
                # account loading must stay private until the player clicks Publish.
                data = data.replace(b"await api('publish',{decks:[{kind:'active',hash:active.hash,deck_name:active.name}]});", b"")
                data += Path(__file__).with_name("local-bridge.js").read_bytes()
            content_type = {".js": "text/javascript", ".html": "text/html", ".css": "text/css"}.get(
                path.suffix, mimetypes.guess_type(path.name)[0] or "text/plain")
            self.send(data, content_type=content_type + "; charset=utf-8")
        except ServiceError as error:
            self.send({"error": str(error)}, error.status)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception:
            self.send({"error": "The local request failed. Please try again."}, 500)

    def api(self, parsed):
        endpoint = parsed.path.removeprefix("/api/")
        length = int(self.headers.get("Content-Length", "0"))
        if length < 0 or length > 150_000:
            return self.send({"error": "Request too large."}, 413)
        try:
            value = json.loads(self.rfile.read(length)) if self.command == "POST" and length else {}
        except ValueError:
            return self.send({"error": "Invalid JSON."}, 400)
        if endpoint == "local-account" and self.command == "GET":
            return self.send({**self.server.client.result, "collector_available":sys.platform == 'win32'})
        if endpoint == "local-launcher" and self.command == "POST":
            self.server.on_action("show")
            return self.send({"ok": True})
        if endpoint == "local-collector" and self.command == "POST":
            self.server.on_action("collector")
            return self.send({"ok": True})
        if endpoint == "simulator-data" and self.command == "GET":
            data, source = self.server.data(urllib.parse.parse_qs(parsed.query).get("refresh") == ["1"])
            return self.send(data, content_type="text/javascript", headers={"X-Simulator-Data": source})
        if endpoint == "connect" and self.command == "POST":
            return self.send(self.server.client.refresh())
        if endpoint not in FORWARDED_ENDPOINTS:
            return self.send({"error": "Not found."}, 404)
        self.send(self.server.client.request(endpoint, value if self.command == "POST" else None))
