"""DailyLife desktop app (Windows and Linux).

Serves the app files on 127.0.0.1 (never reachable from other machines) and shows them in
a native window: Edge WebView2 on Windows, WebKitGTK on Linux. It lives in the system tray:
closing the window hides it, so reminders keep popping up; Quit from the tray menu exits.
Sync goes through Supabase, so the phone and other computers see the same tasks.

Run from source:  python desktop/app.py   (add --hidden to start in the tray)
"""

import os
import shutil
import socket
import subprocess
import sys
import threading
import urllib.request
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
# The Linux package ships pure-Python dependencies in vendor/ next to this file.
if os.path.isdir(os.path.join(HERE, 'vendor')):
    sys.path.insert(0, os.path.join(HERE, 'vendor'))

import pystray  # noqa: E402
import webview  # noqa: E402
from PIL import Image  # noqa: E402

APP = 'DailyLife'
IS_WIN = sys.platform == 'win32'
# Fixed port: the page's origin must stay the same between launches, or the browser
# storage (offline cache, sign-in) would start empty every time.
PORT = 47821
URL = f'http://127.0.0.1:{PORT}/'

if getattr(sys, 'frozen', False):                    # Windows .exe (PyInstaller)
    WEB_DIR = os.path.join(sys._MEIPASS, 'web')
elif os.path.isdir(os.path.join(HERE, 'web')):        # Linux package
    WEB_DIR = os.path.join(HERE, 'web')
else:                                                 # running from the repo
    WEB_DIR = os.path.dirname(HERE)

if IS_WIN:
    DATA_DIR = os.path.join(os.environ.get('LOCALAPPDATA', os.path.expanduser('~')), APP)
else:
    DATA_DIR = os.path.join(os.environ.get('XDG_DATA_HOME', os.path.expanduser('~/.local/share')), 'dailylife')

window = None
tray = None
quitting = False


# ---------- start at login ----------

RUN_KEY = r'Software\Microsoft\Windows\CurrentVersion\Run'
AUTOSTART_FILE = os.path.join(os.environ.get('XDG_CONFIG_HOME', os.path.expanduser('~/.config')),
                              'autostart', 'dailylife.desktop')


def launch_command():
    if getattr(sys, 'frozen', False):
        return f'"{sys.executable}" --hidden'
    if not IS_WIN and shutil.which('dailylife'):
        return 'dailylife --hidden'
    return f'"{sys.executable}" "{os.path.abspath(__file__)}" --hidden'


def autostart_enabled():
    if IS_WIN:
        import winreg
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as k:
                winreg.QueryValueEx(k, APP)
            return True
        except OSError:
            return False
    return os.path.exists(AUTOSTART_FILE)


def set_autostart(on):
    if IS_WIN:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_SET_VALUE) as k:
            if on:
                winreg.SetValueEx(k, APP, 0, winreg.REG_SZ, launch_command())
            else:
                try:
                    winreg.DeleteValue(k, APP)
                except OSError:
                    pass
    elif on:
        os.makedirs(os.path.dirname(AUTOSTART_FILE), exist_ok=True)
        with open(AUTOSTART_FILE, 'w') as f:
            f.write('[Desktop Entry]\nType=Application\nName=DailyLife\n'
                    f'Exec={launch_command()}\nIcon=dailylife\nX-GNOME-Autostart-enabled=true\n')
    elif os.path.exists(AUTOSTART_FILE):
        os.remove(AUTOSTART_FILE)


# ---------- local server ----------

class Handler(SimpleHTTPRequestHandler):
    # Windows can map .js to text/plain in the registry, which breaks ES modules.
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.svg': 'image/svg+xml',
        '.webmanifest': 'application/manifest+json',
    }

    def do_GET(self):
        if self.path == '/__show':  # a second launch asks this one to come forward
            show_window()
            self.send_response(204)
            self.end_headers()
            return
        super().do_GET()

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def log_message(self, *args):  # no console in the .exe
        pass


class Server(ThreadingHTTPServer):
    # On Windows, address reuse lets a second copy bind the same port. Claim it exclusively
    # so a second launch fails to bind and hands over to the running copy instead.
    allow_reuse_address = not IS_WIN

    def server_bind(self):
        if hasattr(socket, 'SO_EXCLUSIVEADDRUSE'):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def start_server():
    server = Server(('127.0.0.1', PORT), partial(Handler, directory=WEB_DIR))
    threading.Thread(target=server.serve_forever, daemon=True).start()


# ---------- window, tray, notifications ----------

def show_window():
    if window:
        window.show()
        window.restore()


def new_task():
    show_window()
    window.evaluate_js("document.querySelector('#add-input')?.focus()")


def notify(title, body):
    if not IS_WIN and shutil.which('notify-send'):
        icon = os.path.join(WEB_DIR, 'icons', 'icon-192.png')
        subprocess.Popen(['notify-send', '-a', APP, '-i', icon, title, body])
    elif tray:
        tray.notify(body, title)


class Api:
    """Called from the page as window.pywebview.api.notify(title, body)."""

    def notify(self, title, body=''):
        notify(title or APP, body or 'Reminder from DailyLife')


def on_closing():
    if quitting:
        return True
    window.hide()
    return False  # keep running in the tray


def quit_app(icon, _item):
    global quitting
    quitting = True
    icon.stop()
    window.destroy()


def start_tray():
    global tray
    tray_png = os.path.join(HERE, 'tray.png')
    image = Image.open(tray_png if os.path.exists(tray_png) else os.path.join(WEB_DIR, 'icons', 'icon-192.png'))
    tray = pystray.Icon(APP, image, APP, menu=pystray.Menu(
        pystray.MenuItem('Open DailyLife', lambda *_: show_window(), default=True),
        pystray.MenuItem('New task', lambda *_: new_task()),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem('Start with Windows' if IS_WIN else 'Start at login',
                         lambda *_: set_autostart(not autostart_enabled()),
                         checked=lambda _item: autostart_enabled()),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem('Quit DailyLife', quit_app),
    ))
    tray.run_detached()
    if IS_WIN and getattr(sys, 'frozen', False):
        threading.Timer(5, promote_tray_icon).start()


def promote_tray_icon():
    """Windows 11 puts new tray icons in the hidden overflow (^). Show DailyLife's icon in the
    visible tray once; if you hide it later, Windows records IsPromoted=0 and this leaves it."""
    import winreg
    base = r'Control Panel\NotifyIconSettings'
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, base) as root:
            for i in range(winreg.QueryInfoKey(root)[0]):
                name = winreg.EnumKey(root, i)
                with winreg.OpenKey(root, name, 0, winreg.KEY_READ | winreg.KEY_SET_VALUE) as k:
                    try:
                        path = winreg.QueryValueEx(k, 'ExecutablePath')[0]
                    except OSError:
                        continue
                    if os.path.normcase(path) != os.path.normcase(sys.executable):
                        continue
                    try:
                        winreg.QueryValueEx(k, 'IsPromoted')
                    except OSError:
                        winreg.SetValueEx(k, 'IsPromoted', 0, winreg.REG_DWORD, 1)
    except OSError:
        pass


def main():
    global window
    try:
        start_server()
    except OSError:
        # Already running: bring that window forward instead of opening a second copy.
        log('already running: asked that copy to show its window')
        try:
            urllib.request.urlopen(URL + '__show', timeout=3)
        except Exception:
            pass
        return

    if IS_WIN:
        # Group the taskbar button under DailyLife's own icon, not Python's.
        import ctypes
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID('DailyLife.App')

    os.makedirs(DATA_DIR, exist_ok=True)
    # Fit the screen: at 125% scaling a 1080p display is only 864 units tall.
    width, height = 1200, 800
    try:
        screen = webview.screens[0]
        width, height = min(width, int(screen.width * 0.85)), min(height, int(screen.height * 0.85))
    except Exception:
        pass
    window = webview.create_window(
        APP, URL, js_api=Api(), width=width, height=height, min_size=(380, 500),
        hidden='--hidden' in sys.argv,
    )
    window.events.closing += on_closing
    start_tray()
    webview.start(private_mode=False, storage_path=os.path.join(DATA_DIR, 'webview'),
                  icon=os.path.join(HERE, 'icon.png') if not IS_WIN else None)


def log(msg):
    """One-line diagnostics in DATA_DIR/dailylife.log (the .exe has no console)."""
    try:
        import datetime
        os.makedirs(DATA_DIR, exist_ok=True)
        path = os.path.join(DATA_DIR, 'dailylife.log')
        if os.path.exists(path) and os.path.getsize(path) > 200_000:
            os.replace(path, path + '.old')
        with open(path, 'a', encoding='utf-8') as f:
            f.write(f'{datetime.datetime.now():%Y-%m-%d %H:%M:%S} {msg}\n')
    except OSError:
        pass


if __name__ == '__main__':
    log(f'start {" ".join(sys.argv[1:])}')
    try:
        main()
        log('exit')
    except Exception:
        import traceback
        log('crash\n' + traceback.format_exc())
        raise
