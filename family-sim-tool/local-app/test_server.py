"""Regression checks for native account isolation and the loopback access gate."""
import http.client
import json
from pathlib import Path
import unittest

from client import CloudClient, parse_account, ServiceError
from unittest.mock import patch
from server import LocalServer


class FakeClient:
    def __init__(self):
        self.active = True
        self.result = {"identity": {"name": "Test"}, "decks": []}
        self.calls = []

    def connected(self):
        return self.active

    def refresh(self):
        self.calls.append("refresh-native-account")
        return self.result

    def request(self, endpoint, value):
        self.calls.append(endpoint)
        return {"ok": True}


class LoopbackTests(unittest.TestCase):
    def setUp(self):
        self.client = FakeClient()
        self.server = LocalServer(self.client, Path(__file__).parents[1] / "public", lambda _: None)
        self.server.start()
        self.cookie = self.server.cookie_name + "=" + self.server.session

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def request(self, path, method="GET", body=None, cookie=True, origin=None, host=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port)
        headers = {}
        if cookie:
            headers["Cookie"] = self.cookie
        if origin:
            headers["Origin"] = origin
        if host:
            headers["Host"] = host
        connection.request(method, path, body=json.dumps(body) if body is not None else None, headers=headers)
        response = connection.getresponse()
        result = response.status, dict(response.getheaders()), response.read()
        connection.close()
        return result

    def test_account_required_for_page_assets_and_data(self):
        for path in ("/", "/app.js", "/engine/data.js", "/api/library"):
            self.assertEqual(self.request(path, cookie=False)[0], 401)
        self.client.active = False
        self.assertEqual(self.request("/")[0], 401)

    def test_launch_link_is_single_use_and_sets_private_cookie(self):
        url = self.server.launch_url().removeprefix(self.server.origin)
        status, headers, _ = self.request(url, cookie=False)
        self.assertEqual(status, 303)
        self.assertIn("HttpOnly", headers["Set-Cookie"])
        self.assertEqual(self.request(url, cookie=False)[0], 401)

    def test_other_websites_cannot_publish_or_refresh(self):
        for path in ("/api/connect", "/api/publish"):
            self.assertEqual(self.request(path, "POST", {}, origin="https://other.example")[0], 403)
        self.assertEqual(self.request("/api/library", host="other.example")[0], 403)
        self.assertEqual(self.client.calls, [])

    def test_refresh_always_uses_native_account(self):
        self.assertEqual(self.request("/api/connect", "POST", {"user_id": "attacker"}, origin=self.server.origin)[0], 200)
        self.assertEqual(self.client.calls, ["refresh-native-account"])

    def test_private_files_and_unknown_endpoints_are_unavailable(self):
        for path in ("/%2e%2e/wrangler.toml", "/api/collector", "/api/arbitrary"):
            self.assertEqual(self.request(path)[0], 404)

    def test_scripts_and_bridge_are_served_as_javascript(self):
        status, headers, data = self.request("/app.js")
        self.assertEqual(status, 200)
        self.assertIn("text/javascript", headers["Content-Type"])
        self.assertIn(b"local-account", data)
        self.assertNotIn(b"await api('publish',{decks:[{kind:'active'", data)

    def test_game_credentials_cannot_be_forwarded_to_cloudflare(self):
        client = CloudClient()
        with patch.object(client.opener, "open") as network:
            for endpoint, value in (("connect", {}), ("publish", {"password":"secret"}),
                                    ("publish", {"decks":[{"kong_token":"secret"}]})):
                with self.assertRaises(ServiceError):
                    client.request(endpoint, value)
            network.assert_not_called()

    def test_game_auth_and_roster_enrollment_are_separate(self):
        result = {"identity":{"name":"Test", "user_id":"123", "guild_id":"5850001", "guild_name":"Dragon Family"}, "decks":[{}]}
        client = CloudClient()
        with patch("game_client.GameClient.verify", return_value=result), patch.object(client, "request") as shared:
            shared.return_value = {"token":"test-tool-key", "identity":result['identity']}
            with patch("client.device_store"):
                self.assertIs(client.connect({"user_id":"123", "password":"local-only"}), result)
            shared.assert_called_once_with('local-register', {'user_id':'123', 'name':'Test'})

    def test_account_parser_preserves_required_auth_only(self):
        account = parse_account(json.dumps({"request": {
            "user_id": "123", "password": "test", "kong_token": "token", "private_field": "exclude",
        }}))
        self.assertEqual(account, {"user_id": "123", "password": "test", "kong_token": "token"})
        with self.assertRaises(ServiceError):
            parse_account("", "123", "******")
        self.assertEqual(parse_account('```json\n{"request":{"user_id":"123","password":"test"}}\n```')["user_id"], "123")
        for invalid in ('[]', 'null', '{"request":[]}'):
            with self.assertRaises(ServiceError):
                parse_account(invalid)


if __name__ == "__main__":
    unittest.main()
