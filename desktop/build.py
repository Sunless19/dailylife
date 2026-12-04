"""Builds the DailyLife desktop app into desktop/dist/.

Windows: DailyLife.exe (PyInstaller), then DailyLife-Setup-<version>.exe (Inno Setup).
  python -m pip install pywebview pystray pillow pyinstaller
Linux:   dailylife_<version>_all.deb (needs dpkg-deb; uses the system's GTK WebKit).
  python3 -m pip install pywebview pystray

Run: python desktop/build.py   The version comes from desktop/VERSION.
"""

import glob
import os
import shutil
import subprocess
import sys

DESK = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(DESK)
DIST = os.path.join(DESK, 'dist')
VERSION = open(os.path.join(DESK, 'VERSION')).read().strip()
WEB_FILES = ['index.html', 'styles.css', 'sw.js', 'manifest.webmanifest']
WEB_DIRS = ['js', 'icons']


def run(*cmd, **kw):
    print('>', ' '.join(cmd), flush=True)
    subprocess.run(cmd, check=True, **kw)


def build_windows():
    nums = (VERSION.split('.') + ['0'] * 4)[:4]
    tup = ', '.join(nums)
    vfile = os.path.join(DESK, 'version_info.txt')
    with open(vfile, 'w', encoding='utf-8') as f:
        f.write(f"""VSVersionInfo(
  ffi=FixedFileInfo(filevers=({tup}), prodvers=({tup})),
  kids=[StringFileInfo([StringTable('040904B0', [
    StringStruct('CompanyName', 'Sunless19'),
    StringStruct('FileDescription', 'DailyLife'),
    StringStruct('FileVersion', '{VERSION}'),
    StringStruct('InternalName', 'DailyLife'),
    StringStruct('OriginalFilename', 'DailyLife.exe'),
    StringStruct('ProductName', 'DailyLife'),
    StringStruct('ProductVersion', '{VERSION}')])]),
    VarFileInfo([VarStruct('Translation', [1033, 1200])])]
)
""")
    data = [f'{os.path.join(ROOT, n)};web' for n in WEB_FILES]
    data += [f'{os.path.join(ROOT, d)};web/{d}' for d in WEB_DIRS]
    data += [f'{os.path.join(DESK, "tray.png")};.']
    cmd = [sys.executable, '-m', 'PyInstaller', '--noconfirm', '--windowed', '--name', 'DailyLife',
           '--icon', os.path.join(DESK, 'icon.ico'), '--version-file', vfile,
           '--distpath', DIST, '--workpath', os.path.join(DESK, 'build'), '--specpath', DESK]
    for d in data:
        cmd += ['--add-data', d]
    run(*cmd, os.path.join(DESK, 'app.py'))

    candidates = glob.glob(r'C:\Program Files*\Inno Setup 6\ISCC.exe')
    candidates += glob.glob(os.path.join(os.environ.get('LOCALAPPDATA', ''), 'Programs', 'Inno Setup 6', 'ISCC.exe'))
    iscc = shutil.which('iscc') or next(iter(candidates), None)
    if not iscc:
        print('Inno Setup not found: skipped the installer. dist/DailyLife/DailyLife.exe still works.')
        return
    run(iscc, f'/DAppVersion={VERSION}', os.path.join(DESK, 'installer', 'dailylife.iss'))


def build_linux():
    pkg = os.path.join(DESK, 'build', 'deb')
    shutil.rmtree(pkg, ignore_errors=True)
    lib = os.path.join(pkg, 'usr', 'lib', 'dailylife')
    web = os.path.join(lib, 'web')
    os.makedirs(web)
    for n in WEB_FILES:
        shutil.copy(os.path.join(ROOT, n), web)
    for d in WEB_DIRS:
        shutil.copytree(os.path.join(ROOT, d), os.path.join(web, d))
    for n in ('app.py', 'tray.png', 'icon.png'):
        shutil.copy(os.path.join(DESK, n), lib)
    # Pure-Python libraries go in vendor/; GTK, WebKit, Pillow and the tray come from the system.
    run(sys.executable, '-m', 'pip', 'install', '--no-deps', '--target', os.path.join(lib, 'vendor'),
        'pywebview', 'proxy_tools', 'bottle', 'typing_extensions', 'pystray', 'six', 'python-xlib')

    bin_dir = os.path.join(pkg, 'usr', 'bin')
    os.makedirs(bin_dir)
    launcher = os.path.join(bin_dir, 'dailylife')
    with open(launcher, 'w') as f:
        f.write('#!/bin/sh\nexec /usr/bin/python3 /usr/lib/dailylife/app.py "$@"\n')
    os.chmod(launcher, 0o755)

    apps = os.path.join(pkg, 'usr', 'share', 'applications')
    os.makedirs(apps)
    with open(os.path.join(apps, 'dailylife.desktop'), 'w') as f:
        f.write('[Desktop Entry]\nType=Application\nName=DailyLife\n'
                'Comment=Tasks for today and for months from now, synced across your devices\n'
                'Exec=dailylife\nIcon=dailylife\nTerminal=false\nCategories=Office;ProjectManagement;Utility;\n'
                'Keywords=todo;tasks;reminders;planner;\nStartupWMClass=app.py\n')
    for size in ('256x256', 'scalable'):
        d = os.path.join(pkg, 'usr', 'share', 'icons', 'hicolor', size, 'apps')
        os.makedirs(d)
        if size == 'scalable':
            shutil.copy(os.path.join(ROOT, 'icons', 'icon.svg'), os.path.join(d, 'dailylife.svg'))
        else:
            shutil.copy(os.path.join(DESK, 'icon.png'), os.path.join(d, 'dailylife.png'))

    debian = os.path.join(pkg, 'DEBIAN')
    os.makedirs(debian)
    with open(os.path.join(debian, 'control'), 'w') as f:
        f.write(f"""Package: dailylife
Version: {VERSION}
Architecture: all
Maintainer: Sunless19 <noreply@github.com>
Homepage: https://github.com/Sunless19/dailylife
Section: utils
Priority: optional
Depends: python3 (>= 3.9), python3-gi, gir1.2-gtk-3.0, gir1.2-webkit2-4.1 | gir1.2-webkit2-4.0, gir1.2-ayatanaappindicator3-0.1 | gir1.2-appindicator3-0.1, python3-pil, libnotify-bin
Description: To-do app for today and for months from now
 Tasks with My Day, Planned, priorities, steps, repeats and reminders.
 Syncs with the phone app through Supabase and lives in the system tray.
""")
    os.makedirs(DIST, exist_ok=True)
    out = os.path.join(DIST, f'dailylife_{VERSION}_all.deb')
    run('dpkg-deb', '--root-owner-group', '--build', pkg, out)


if __name__ == '__main__':
    build_windows() if sys.platform == 'win32' else build_linux()
