"""Native account verification followed by the locally served Family Sim Tool."""
import importlib.util
import json
import os
from pathlib import Path
import queue
import sys
import threading
import time
import tkinter as tk
from tkinter import messagebox, ttk
import urllib.request
import webbrowser

from client import API_ROOT, SITE, USER_AGENT, CloudClient, ServiceError, parse_account
from server import LocalServer
import native_storage
from network import opener

ASSETS = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
PROJECT = Path(__file__).resolve().parents[1]
PUBLIC = ASSETS / "public" if getattr(sys, "frozen", False) else PROJECT / "public"
COLLECTOR = ASSETS / "collector" if getattr(sys, "frozen", False) else PROJECT / "desktop-collector"
DATA = native_storage.data_directory()


def secure_store():
    return native_storage


class Launcher(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title("Family Sim Tool — Local")
        self.geometry("700x610")
        self.minsize(620, 550)
        self.events = queue.Queue()
        self.local = None
        self.collector = None
        self.working = False
        self.closed = False
        self.accounts = []
        self.loaded_auth = None
        frame = ttk.Frame(self, padding=20)
        frame.pack(fill="both", expand=True)
        ttk.Label(frame, text="Family Sim Tool", font=("Segoe UI", 20, "bold")).pack(anchor="w")
        ttk.Label(frame, text="Local simulations · shared alliance decks on Cloudflare").pack(anchor="w", pady=(4, 12))
        ttk.Label(frame, text="Verify your Spellstone account here to open the browser tool.",
                  wraplength=640).pack(anchor="w")
        ttk.Label(frame, text="Verification contacts Spellstone directly. Game credentials are never sent to Cloudflare.",
                  wraplength=640).pack(anchor="w", pady=(4, 12))
        self.account_choice = ttk.Combobox(frame, state="readonly")
        self.account_choice.pack(fill="x")
        self.account_choice.bind("<<ComboboxSelected>>", self.select_account)
        account_actions = ttk.Frame(frame)
        account_actions.pack(fill="x", pady=6)
        ttk.Button(account_actions, text="New Account", command=self.new_account).pack(side="left")
        ttk.Button(account_actions, text="Remove Saved Account", command=self.remove_account).pack(side="left", padx=6)
        ttk.Label(frame, text="Import Spellstone API Response").pack(anchor="w", pady=(8, 3))
        ttk.Button(frame, text="Paste API Response from Clipboard", command=self.import_response).pack(anchor="w", pady=(0, 4))
        self.response = tk.Text(frame, height=3, wrap="none", state="disabled")
        self.response.pack(fill="x")
        self.response.bind("<<Paste>>", self.import_response)
        self.response.bind("<Control-v>", self.import_response)
        fields = ttk.Frame(frame)
        fields.pack(fill="x", pady=10)
        fields.columnconfigure(1, weight=1)
        fields.columnconfigure(3, weight=2)
        ttk.Label(fields, text="Player ID").grid(row=0, column=0, sticky="w", padx=(0, 6))
        self.user_id = tk.StringVar()
        ttk.Entry(fields, textvariable=self.user_id, width=17).grid(row=0, column=1, sticky="ew")
        ttk.Label(fields, text="API Credential").grid(row=0, column=2, padx=8)
        self.credential = tk.StringVar()
        ttk.Entry(fields, textvariable=self.credential, show="•").grid(row=0, column=3, sticky="ew")
        self.remember = tk.BooleanVar(value=True)
        ttk.Checkbutton(frame, text="Remember Account on This Computer", variable=self.remember).pack(anchor="w")
        actions = ttk.Frame(frame)
        actions.pack(fill="x", pady=12)
        self.connect_button = ttk.Button(actions, text="Verify & Open Tool", command=self.connect)
        self.connect_button.pack(side="left")
        self.open_button = ttk.Button(actions, text="Open Browser Again", command=self.open_browser, state="disabled")
        self.open_button.pack(side="left", padx=8)
        self.collect_button = ttk.Button(actions, text="Open Deck Collector", command=self.open_collector, state="disabled")
        self.collect_button.pack(side="left")
        if sys.platform != 'win32':
            self.collect_button.pack_forget()
        self.status = tk.StringVar(value="Connect an account from Dragon Family, Family Inc, Kinderdraken Family or LastSouls.")
        ttk.Label(frame, textvariable=self.status, wraplength=640).pack(anchor="w", pady=8)
        ttk.Label(frame, text="Keep this launcher open while using the browser tool.\n"
                  "An unofficial Spellstone tool for the Dragon Family alliance.",
                  wraplength=640).pack(anchor="w", side="bottom", pady=8)
        self.protocol("WM_DELETE_WINDOW", self.close)
        self.load_accounts()
        self.after(150, self.poll)

    def load_accounts(self):
        path = DATA / "accounts.dat"
        if path.exists():
            try:
                self.accounts = secure_store().load(path)
            except (OSError, ValueError):
                self.status.set("Saved accounts could not be unlocked. Enter your account again.")
        self.render_accounts()

    def show_import(self, text=""):
        self.response.configure(state="normal")
        self.response.delete("1.0", "end")
        self.response.insert("1.0", text)
        self.response.configure(state="disabled")

    def import_response(self, _event=None):
        if self.working:
            return "break"
        try:
            text = self.clipboard_get()
        except tk.TclError:
            self.status.set("The clipboard is empty. Copy the complete game API response first.")
            return "break"
        self.working = True
        self.connect_button.configure(state="disabled")
        self.status.set("Reading the copied response locally…")
        self.loaded_auth = None
        self.user_id.set("")
        self.credential.set("")
        self.account_choice.set("")
        self.show_import("Importing… The full response will not be displayed or uploaded.")
        def work():
            try:
                self.events.put(("imported", parse_account(text)))
            except ServiceError as error:
                self.events.put(("error", str(error)))
            except Exception:
                self.events.put(("error", "Could not read the copied response. Copy one complete JSON response."))
        threading.Thread(target=work, daemon=True).start()
        return "break"

    def render_accounts(self, selected=None):
        self.account_choice["values"] = [row["name"] + " · " + row["guild_name"] for row in self.accounts]
        if self.accounts:
            index = next((i for i, row in enumerate(self.accounts) if row["auth"]["user_id"] == selected), 0)
            self.account_choice.current(index)
            self.select_account()
        else:
            self.account_choice.set("No Saved Accounts")

    def select_account(self, _event=None):
        index = self.account_choice.current()
        if index < 0 or self.working:
            return
        row = self.accounts[index]
        self.loaded_auth = dict(row["auth"])
        self.user_id.set(row["auth"]["user_id"])
        self.credential.set(row["auth"]["password"])
        self.show_import()

    def new_account(self):
        if self.working:
            return
        self.account_choice.set("")
        self.loaded_auth = None
        self.user_id.set("")
        self.credential.set("")
        self.show_import()

    def remove_account(self):
        index = self.account_choice.current()
        if index < 0 or self.working:
            return
        if not messagebox.askyesno("Remove Saved Account", "Remove " + self.accounts[index]["name"] + " from this computer?", parent=self):
            return
        rows = self.accounts[:index] + self.accounts[index + 1:]
        try:
            secure_store().save(DATA / "accounts.dat", rows)
            self.accounts = rows
            self.new_account()
            self.render_accounts()
        except OSError:
            self.status.set("Could not update saved accounts.")

    def connect(self):
        if self.working:
            return
        if self.collector and self.collector.winfo_exists() and self.collector.process and self.collector.process.poll() is None:
            self.collector.command("stop")
            self.status.set("Stopping collection and restoring proxy settings. Verify again after collection stops.")
            return
        try:
            account = parse_account("", self.user_id.get(), self.credential.get())
            if self.loaded_auth and all(
                account[key] == self.loaded_auth.get(key) for key in ("user_id", "password")
            ):
                account = dict(self.loaded_auth)
        except ServiceError as error:
            self.status.set(str(error))
            return
        if self.local and not messagebox.askyesno(
            "Switch Account", "Close the current browser session and verify this account? Stop any running simulation first.", parent=self
        ):
            return
        self.stop_local()
        self.working = True
        self.connect_button.configure(state="disabled")
        self.status.set("Verifying guild membership and loading decks and inventory…")
        remember = self.remember.get()

        def work():
            try:
                client = CloudClient()
                result = client.connect(account)
                self.events.put(("connected", (client, result, account, remember)))
            except ServiceError as error:
                self.events.put(("error", str(error)))
            except Exception:
                self.events.put(("error", "Could not connect. Please try again."))
        threading.Thread(target=work, daemon=True).start()

    def stop_local(self):
        self.open_button.configure(state="disabled")
        self.collect_button.configure(state="disabled")
        if self.local:
            local, self.local = self.local, None
            local.session = ""
            local.shutdown()
            local.server_close()
        if self.collector:
            self.collector.close()
            self.collector = None

    def open_browser(self):
        if not self.local or not self.local.client.connected():
            self.status.set("Verify your account again to open the tool.")
            return
        webbrowser.open(self.local.launch_url())

    def open_collector(self):
        if self.working or not self.local or not self.local.client.connected():
            self.status.set("Verify an account before opening the collector.")
            return
        if self.collector and self.collector.winfo_exists():
            self.collector.lift()
            return
        if os.name != "nt":
            self.status.set("The existing proxy collector currently supports Windows.")
            return
        self.working = True
        self.status.set("Linking the collector to your verified account…")
        client = self.local.client

        def work():
            try:
                self.events.put(("collector", (client, client.link_collector())))
            except Exception:
                self.events.put(("error", "Could not link the collector. Verify the account and try again."))
        threading.Thread(target=work, daemon=True).start()

    def create_collector(self, login):
        sys.path.insert(0, str(COLLECTOR))
        spec = importlib.util.spec_from_file_location("family_collector", COLLECTOR / "app.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        module.ASSETS = COLLECTOR
        module.SITE = self.local.origin

        class CollectorClient:
            def __init__(self):
                self.token = login["token"]
                self.opener = opener()

            def post(self, path, data):
                request = urllib.request.Request(
                    API_ROOT + path.removeprefix("/api/"), data=json.dumps(data).encode(),
                    headers={"Origin": SITE, "Content-Type": "application/json",
                             "Authorization": "Bearer " + self.token, "User-Agent": USER_AGENT},
                )
                with self.opener.open(request, timeout=60) as response:
                    return json.load(response)

        module.Client = CollectorClient

        class LinkedCollector(module.App):
            def restore_login(window):
                window.client.token = login["token"]
                window.connected = True
                window.expires = login["identity"]["expires"]
                window.show_account(login["identity"])
                window.status.set("Linked to your verified account. Captured decks sync to Cloudflare automatically.")

            def pair(window):
                window.restore_login()

        self.collector = LinkedCollector(self)

    def poll(self):
        while not self.events.empty():
            kind, value = self.events.get()
            if kind == "imported":
                self.working = False
                self.connect_button.configure(state="normal")
                self.loaded_auth = value
                self.user_id.set(value['user_id'])
                self.credential.set(value['password'])
                self.account_choice.set("")
                self.show_import("Response imported. Player ID: " + value['user_id'] + "\nRequired credentials were extracted locally. Click Verify & Open Tool.")
                self.status.set("Ready to verify directly with Spellstone. Nothing has been sent to Cloudflare.")
            elif kind == "connected":
                self.working = False
                self.connect_button.configure(state="normal")
                client, result, account, remember = value
                warning = ""
                if remember:
                    try:
                        row = {"name": result["identity"]["name"],
                               "guild_name": result["identity"]["guild_name"], "auth": account}
                        rows = [r for r in self.accounts if r["auth"]["user_id"] != account["user_id"]] + [row]
                        secure_store().save(DATA / "accounts.dat", rows)
                        self.accounts = rows
                        self.render_accounts(account["user_id"])
                    except OSError:
                        warning = " This account could not be saved."
                self.show_import()
                self.local = LocalServer(client, PUBLIC, lambda action: self.events.put((action, None)))
                self.local.start()
                self.open_button.configure(state="normal")
                self.collect_button.configure(state="normal")
                sharing = " · Cloudflare sharing connected" if result.get('shared_connected') else " · Sharing unavailable: " + result.get('sharing_error', 'verify again')
                self.status.set("Verified directly with Spellstone: " + result["identity"]["name"] + " · " + result["identity"]["guild_name"] + sharing + warning)
                self.open_browser()
            elif kind == "show":
                self.deiconify()
                self.lift()
            elif kind == "collector" and value is None:
                self.open_collector()
            elif kind == "collector":
                self.working = False
                client, login = value
                if self.local and self.local.client is client:
                    try:
                        self.create_collector(login)
                        self.status.set("Collector opened. Enemy decks sync to Cloudflare.")
                    except Exception:
                        self.status.set("Could not open the collector component.")
            elif kind == "error":
                self.working = False
                self.connect_button.configure(state="normal")
                self.status.set(value)
        if not self.closed:
            self.after(150, self.poll)

    def close(self):
        if self.local and not messagebox.askyesno(
            "Close Family Sim Tool", "Close the local server? Stop browser simulations before closing.", parent=self
        ):
            return
        if self.collector and self.collector.winfo_exists() and self.collector.process and self.collector.process.poll() is None:
            self.collector.command("stop")
            self.status.set("Stopping collection and restoring proxy settings. Close again after collection stops.")
            return
        self.closed = True
        self.stop_local()
        self.destroy()


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--self-check":
        from types import SimpleNamespace
        app = Launcher()
        app.withdraw()
        try:
            assert (PUBLIC / "index.html").is_file()
            assert (PUBLIC / "engine/simulator.js").is_file()
            if sys.platform == 'win32' and getattr(sys, 'frozen', False):
                assert (COLLECTOR / "SpellstoneCollector.exe").is_file()
            assert Path(__file__).with_name("local-bridge.js").is_file()
            checks = ["native launcher", "bundled simulator", "local browser bridge"]
            opener()
            checks.append('HTTPS trust store')
            if sys.platform == 'win32':
                store = native_storage.windows_store()
                assert store.protect(store.protect(b"self-check"), True) == b"self-check"
                app.local = SimpleNamespace(origin="http://127.0.0.1:1")
                app.create_collector({"token": "self-check", "identity": {
                    "name": "Self Check", "guild_name": "Test", "expires": time.time() + 3600,
                }})
                app.collector.withdraw()
                app.collector.restore_login()
                app.update()
                assert app.collector.tk is app.tk
                checks.extend(["collector dependencies", "Windows encrypted storage"])
            Path(sys.argv[2]).write_text(json.dumps({"passed": True, "checks":checks}))
        finally:
            if app.collector:
                app.collector.destroy()
            app.closed = True
            app.destroy()
    else:
        Launcher().mainloop()
