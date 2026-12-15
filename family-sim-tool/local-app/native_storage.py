"""Native credential storage; never falls back to plaintext secret files."""
import importlib.util
import json
import os
from pathlib import Path
import sys

SERVICE = 'FamilySimToolLocal'

def data_directory():
    if sys.platform == 'win32':
        return Path(os.environ.get('LOCALAPPDATA', Path.home() / 'AppData/Local')) / SERVICE
    if sys.platform == 'darwin':
        return Path.home() / 'Library/Application Support' / SERVICE
    return Path(os.environ.get('XDG_DATA_HOME', Path.home() / '.local/share')) / SERVICE

def windows_store():
    source = (Path(sys._MEIPASS) / 'collector/saved_login.py' if getattr(sys, 'frozen', False)
              else Path(__file__).parents[1] / 'desktop-collector/saved_login.py')
    spec = importlib.util.spec_from_file_location('native_dpapi', source)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

def backend():
    try:
        if sys.platform == 'darwin':
            from keyring.backends.macOS import Keyring
        else:
            from keyring.backends.SecretService import Keyring
        store = Keyring()
        if store.priority <= 0:
            raise OSError()
        return store
    except Exception:
        raise OSError('The system credential store is unavailable or locked. Unlock Keychain or your desktop keyring; you can still connect without remembering the account.') from None

def save(path, value):
    path = Path(path)
    if sys.platform == 'win32':
        return windows_store().save(path, value)
    try:
        backend().set_password(SERVICE, path.name, json.dumps(value))
        path.parent.mkdir(parents=True, exist_ok=True)
        # Marker only: secret data resides exclusively in the OS credential store.
        temp = path.with_suffix('.tmp')
        temp.write_text('{"system_keyring":true}', encoding='utf-8')
        temp.chmod(0o600)
        temp.replace(path)
    except Exception:
        raise OSError('Could not save to the system credential store. No plaintext credentials were saved.') from None

def load(path):
    path = Path(path)
    if sys.platform == 'win32':
        return windows_store().load(path)
    try:
        value = backend().get_password(SERVICE, path.name)
        if value is None:
            raise OSError()
        return json.loads(value)
    except Exception:
        raise OSError('Saved credentials could not be unlocked in the system credential store.') from None
