import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import native_storage as storage
from build import target_label

class MemoryKeyring:
    def __init__(self): self.secrets={}
    def set_password(self, service, name, value): self.secrets[(service,name)]=value
    def get_password(self, service, name): return self.secrets.get((service,name))

class NativeStorageTests(unittest.TestCase):
    def test_mac_and_linux_markers_never_contain_credentials(self):
        for system in ('darwin','linux'):
            with self.subTest(system=system), tempfile.TemporaryDirectory() as directory:
                path=Path(directory)/'accounts.dat'; backend=MemoryKeyring()
                with patch.object(storage.sys,'platform',system),patch.object(storage,'backend',return_value=backend):
                    value=[{'auth':{'password':'private-game-secret'}}]
                    storage.save(path,value)
                    self.assertEqual(storage.load(path),value)
                    self.assertNotIn('private-game-secret',path.read_text())
                    self.assertEqual(json.loads(path.read_text()),{'system_keyring':True})
    def test_locked_keyring_does_not_fall_back_to_plaintext(self):
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'accounts.dat'
            with patch.object(storage.sys,'platform','linux'),patch.object(storage,'backend',side_effect=OSError('locked')):
                with self.assertRaises(OSError): storage.save(path,{'password':'private'})
                self.assertFalse(path.exists())
                with self.assertRaises(OSError): storage.load(path)
    def test_windows_keeps_existing_dpapi_format(self):
        with patch.object(storage.sys,'platform','win32'),patch.object(storage,'windows_store') as factory:
            storage.save(Path('test.dat'),{'a':1}); factory.return_value.save.assert_called_once_with(Path('test.dat'),{'a':1})
            storage.load(Path('test.dat')); factory.return_value.load.assert_called_once_with(Path('test.dat'))
    def test_build_targets(self):
        self.assertEqual(target_label('darwin','arm64'),'macOS-AppleSilicon')
        self.assertEqual(target_label('darwin','x86_64'),'macOS-Intel')
        self.assertEqual(target_label('darwin','universal2'),'macOS-Universal')
        self.assertEqual(target_label('linux','x86_64'),'Linux-x86_64')
        with self.assertRaises(ValueError):target_label('darwin','unknown')

if __name__=='__main__':unittest.main()
