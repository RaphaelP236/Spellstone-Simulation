"""Local game verification and a separate, credential-free shared-data client."""
import hashlib
import http.cookiejar
import json
import re
import secrets
import threading
import time
import urllib.error
import urllib.request
import os
import sys
import importlib.util
from pathlib import Path
import native_storage
from network import opener

SITE = "https://family-guild-tool.family-tool.workers.dev"
API_ROOT = SITE + "/api/local-sharing/"
USER_AGENT = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
              "Chrome/131.0.0.0 Safari/537.36 FamilySimLocal/1.0")
AUTH_FIELDS = (
    "password", "kong_id", "kong_token", "kong_name", "kong_vars",
    "unity", "client_version", "platform", "client_time", "client_signature",
)


def device_store():
    return native_storage


class ServiceError(Exception):
    def __init__(self, message, status=502):
        super().__init__(message)
        self.status = status


def parse_account(text="", user_id="", password=""):
    if text.strip():
        try:
            text = text.strip().lstrip('\ufeff')
            if text.startswith('```'):
                text = re.sub(r'^```(?:json)?\s*\n?([\s\S]*?)\n?```$', r'\1', text)
            if len(text) > 20_000_000:
                raise ValueError()
            raw = json.loads(text)
            if not isinstance(raw, dict):
                raise ValueError()
            source = raw.get("request", raw)
            if not isinstance(source, dict):
                raise ValueError()
            user_id = source.get("user_id", raw.get("user_data", {}).get("user_id", ""))
            password = source.get("password", "")
        except (ValueError, AttributeError):
            raise ServiceError("Paste a game API response containing its request.", 400) from None
    else:
        source = {}
    user_id, password = str(user_id).strip(), str(password).strip()
    if not re.fullmatch(r"\d{1,15}", user_id) or not password or len(password) > 200:
        raise ServiceError("Enter the Spellstone player ID and API credential.", 400)
    if re.fullmatch(r"[*•●]+", password):
        raise ServiceError("The credential contains masking characters. Copy its original value.", 400)
    return {**{key: source[key] for key in AUTH_FIELDS if source.get(key) is not None},
            "user_id": user_id, "password": password}


class CloudClient:
    def __init__(self):
        self.cookies = http.cookiejar.CookieJar()
        self.opener = opener(urllib.request.HTTPCookieProcessor(self.cookies))
        self.lock = threading.RLock()
        self.account = None
        self.result = None
        self.shared_token = None

    def request(self, endpoint, value=None):
        def contains_credentials(item):
            if isinstance(item, dict):
                return any(key in set(AUTH_FIELDS) | {"auth", "request"}
                           or contains_credentials(child) for key, child in item.items())
            return isinstance(item, list) and any(contains_credentials(child) for child in item)
        if endpoint == "connect" or contains_credentials(value):
            raise ServiceError("Game credentials must only be sent directly to Spellstone.", 400)
        if not self.shared_token and endpoint != "local-register":
            if endpoint == "library" and value is None:
                return {"guilds": [], "decks": [], "enemies": [], "can_view_core_guilds": False,
                        "sharing_unlinked": True}
            raise ServiceError("Cloudflare sharing needs a separate tool key. Your local decks and simulations are available.", 403)
        payload = None if value is None else json.dumps(value).encode()
        request = urllib.request.Request(
            API_ROOT + endpoint, data=payload,
            headers={"Content-Type": "application/json", "Origin": SITE,
                     "Accept": "application/json", "User-Agent": USER_AGENT,
                     **({"Authorization": "Bearer " + self.shared_token} if self.shared_token else {})},
            method="GET" if value is None else "POST",
        )
        with self.lock:
            try:
                with self.opener.open(request, timeout=120) as response:
                    return json.load(response)
            except urllib.error.HTTPError as error:
                try:
                    message = json.load(error).get("error")
                except (ValueError, AttributeError):
                    message = None
                raise ServiceError(message or "Cloudflare service returned HTTP " + str(error.code), error.code) from None
            except (OSError, ValueError):
                raise ServiceError("Could not reach the shared service. Please try again.") from None

    def connect(self, account):
        from game_client import GameClient
        result = GameClient().verify(account)
        if not isinstance(result.get("identity"), dict) or not result.get("decks"):
            raise ServiceError("The service did not return a verified account and decks.")
        self.account = dict(account)
        self.result = result
        result['shared_connected'] = False
        key_path = native_storage.data_directory() / ('sharing-' + account['user_id'] + '.dat')
        try:
            if not self.shared_token and key_path.is_file():
                try:
                    stored = device_store().load(key_path)
                    if stored.get('user_id') == account['user_id']:
                        self.shared_token = stored.get('token')
                except (OSError, ValueError):
                    pass
            shared_identity = None
            if self.shared_token:
                try:
                    shared_identity = self.request('local-session')['identity']
                except ServiceError as error:
                    if error.status != 401:
                        raise
                    self.shared_token = None
            if not shared_identity:
                enrollment = self.request('local-register', {'user_id':result['identity']['user_id'], 'name':result['identity']['name']})
                self.shared_token = enrollment['token']
                shared_identity = enrollment['identity']
                try:
                    device_store().save(key_path, {'user_id':account['user_id'], 'token':self.shared_token})
                except OSError:
                    pass
            if str(shared_identity['user_id']) != account['user_id']:
                self.shared_token = None
                raise ServiceError('The tool key belongs to another player. Verify again.',401)
            result['identity'].update({k:shared_identity[k] for k in ('name','guild_id','guild_name')})
            result['shared_connected'] = True
        except (ServiceError, OSError, ValueError, KeyError, TypeError) as error:
            self.shared_token = None
            result['sharing_error'] = (str(error) if isinstance(error, ServiceError)
                                       else 'Could not unlock the saved tool key. Verify again to reconnect sharing.')
        return result

    def connected(self):
        return bool(self.result and self.result.get("expires_at", 0) > time.time())

    def refresh(self):
        if not self.account:
            raise ServiceError("Connect again in the launcher.", 401)
        return self.connect(self.account)

    def link_collector(self):
        if self.shared_token:
            return {'token':self.shared_token,'identity':{**self.result['identity'],'expires':int(time.time())+8*3600}}
        # Existing collector device credentials are tool-specific, not game logins.
        # Reuse only the device belonging to the account verified locally.
        path = Path(os.environ.get("LOCALAPPDATA", Path.home())) / "FamilyDeckCollector/login.dat"
        assets = Path(__file__).parents[1] / "desktop-collector/saved_login.py"
        if getattr(sys, "frozen", False):
            assets = Path(sys._MEIPASS) / "collector/saved_login.py"
        if os.name == "nt" and path.is_file():
            try:
                spec = importlib.util.spec_from_file_location("collector_store", assets)
                store = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(store)
                login = store.load(path)
                if (str(login['identity']['user_id']) == self.result['identity']['user_id']
                        and login['identity']['expires'] > time.time()):
                    return login
            except (OSError, ValueError, KeyError, TypeError):
                pass
        raise ServiceError("Cloudflare sharing is not connected. Verify again in the launcher.", 403)
