"""Build standalone releases on the operating system they target."""
from pathlib import Path
import os
import platform
import shutil
import subprocess
import sys
import tarfile
import zipfile
import argparse

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parent
WORKSPACE = PROJECT.parent
BUILD = HERE / '.build'
DIST = HERE / 'dist'
STAGE = BUILD / 'assets' / sys.platform
NAME = 'FamilySimTool-Local'


def target_label(system, architecture):
    if system == 'win32': return 'Windows'
    if system == 'darwin':
        if architecture == 'universal2': return 'macOS-Universal'
        if architecture not in ('arm64', 'x86_64'): raise ValueError('Unsupported Mac architecture')
        return 'macOS-' + ('AppleSilicon' if architecture == 'arm64' else 'Intel')
    if system == 'linux':
        if architecture not in ('x86_64', 'aarch64', 'arm64'): raise ValueError('Unsupported Linux architecture')
        return 'Linux-' + architecture
    raise ValueError('Build on Windows, macOS or Linux.')


def build(mac_arch=None):
    if mac_arch and sys.platform != 'darwin': raise ValueError('Mac apps must be built on macOS.')
    label = target_label(sys.platform, mac_arch or platform.machine())
    STAGE.mkdir(parents=True, exist_ok=True)
    public = STAGE / 'public'
    public.mkdir(exist_ok=True)
    # Explicit allowlist: no user data, cloud credentials or unrelated files.
    for path in (PROJECT / 'public').iterdir():
        if path.is_file() and path.suffix in {'.html', '.css', '.js'}:
            shutil.copy2(path, public / path.name)
    engine = public / 'engine'
    engine.mkdir(exist_ok=True)
    for name in ('data.js', 'seedrandom.js', 'simulator.js', 'LICENSE.txt'):
        shutil.copy2(PROJECT / 'public/engine' / name, engine / name)
    command = [sys.executable, '-m', 'PyInstaller', '--noconfirm', '--clean',
               '--onefile', '--windowed', '--name', NAME, '--distpath', str(DIST),
               '--workpath', str(BUILD / 'pyinstaller'), '--specpath', str(BUILD),
               '--paths', str(HERE), '--hidden-import', 'http.cookiejar',
               '--add-data', str(public) + os.pathsep + 'public',
               '--add-data', str(HERE / 'local-bridge.js') + os.pathsep + '.']
    if sys.platform == 'win32':
        collector = STAGE / 'collector'
        collector.mkdir(exist_ok=True)
        for name in ('app.py', 'saved_login.py', 'sync_core.py', 'cards.json'):
            shutil.copy2(PROJECT / 'desktop-collector' / name, collector / name)
        helper = WORKSPACE / 'mass-sim/guild_app/collector_proxy/publish/SpellstoneCollector.exe'
        if not helper.is_file(): raise SystemExit('Build the existing Windows collector proxy first.')
        shutil.copy2(helper, collector / helper.name)
        command += ['--hidden-import', 'ctypes.wintypes', '--add-data', str(collector) + os.pathsep + 'collector']
    else:
        command += ['--collect-submodules', 'keyring.backends']
        if sys.platform == 'darwin':
            command += ['--osx-bundle-identifier', 'community.dragonfamily.simtool']
            if mac_arch: command += ['--target-arch', mac_arch]
    subprocess.run(command + [str(HERE / 'launcher.py')], check=True,
                   env=dict(os.environ, PYINSTALLER_CONFIG_DIR=str(BUILD / 'cache')))
    release = BUILD / ('release-' + label)
    release.mkdir(exist_ok=True)
    shutil.copy2(HERE / 'README.md', release / 'README.md')
    licenses = release / 'licenses'
    licenses.mkdir(exist_ok=True)
    shutil.copy2(engine / 'LICENSE.txt', licenses / 'SIMSpellstone-LICENSE.txt')
    if sys.platform == 'win32':
        shutil.copy2(DIST / (NAME + '.exe'), release / (NAME + '.exe'))
        for path in (WORKSPACE / 'mass-sim/guild_app/licenses/collector').rglob('*'):
            if path.is_file(): shutil.copy2(path, licenses / path.name)
    elif sys.platform == 'darwin':
        app = DIST / (NAME + '.app')
        # ditto preserves framework symlinks and bundle metadata.
        subprocess.run(['ditto', str(app), str(release / app.name)], check=True)
    else:
        binary = release / NAME
        shutil.copy2(DIST / NAME, binary)
        binary.chmod(0o755)
    if sys.platform == 'linux':
        artifact = DIST / (NAME + '-' + label + '.tar.gz')
        with tarfile.open(artifact, 'w:gz') as archive:
            archive.add(release, arcname=NAME)
    else:
        artifact = DIST / (NAME + '-' + label + '.zip')
        if sys.platform == 'darwin':
            subprocess.run(['ditto', '-c', '-k', '--sequesterRsrc', '--keepParent', str(release), str(artifact)], check=True)
        else:
            with zipfile.ZipFile(artifact, 'w', zipfile.ZIP_DEFLATED) as archive:
                for path in release.rglob('*'):
                    if path.is_file(): archive.write(path, path.relative_to(release))
    print(artifact)
    return artifact


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--mac-arch', choices=('arm64','x86_64','universal2'))
    build(parser.parse_args().mac_arch)
