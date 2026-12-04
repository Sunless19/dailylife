"""Prepares the Capacitor Android project for DailyLife. Run from mobile/:

  1. python prepare.py www        copies the app files into www/ (before `npx cap add android`)
  2. python prepare.py android    icons, splash, permissions and version (after `cap add android`)

Needs Pillow. The version comes from desktop/VERSION.
"""

import glob
import os
import re
import shutil
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, 'desktop'))
import make_art  # noqa: E402

RES = os.path.join(HERE, 'android', 'app', 'src', 'main', 'res')
VERSION = open(os.path.join(ROOT, 'desktop', 'VERSION')).read().strip()
DENSITIES = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
DARK = (23, 25, 29)


def www():
    out = os.path.join(HERE, 'www')
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out)
    for n in ('index.html', 'styles.css', 'manifest.webmanifest'):
        shutil.copy(os.path.join(ROOT, n), out)
    for d in ('js', 'icons'):
        shutil.copytree(os.path.join(ROOT, d), os.path.join(out, d))
    # The Capacitor runtime, so the page can reach native plugins without a bundler.
    shutil.copy(os.path.join(HERE, 'node_modules', '@capacitor', 'core', 'dist', 'capacitor.js'), out)
    index = os.path.join(out, 'index.html')
    html = open(index, encoding='utf-8').read()
    html = html.replace('<head>', '<head>\n  <script src="capacitor.js"></script>', 1)
    open(index, 'w', encoding='utf-8').write(html)


def stat_icon(size):
    """White silhouette for the notification bar: the ring and check, no background."""
    mark = make_art.glyph(size, background=False, inset=0.0)
    alpha = mark.getchannel('A').point(lambda a: 255 if a > 140 else 0)
    white = Image.new('RGBA', mark.size, (255, 255, 255, 0))
    white.putalpha(alpha)
    return white


def android():
    big = make_art.glyph(1024)
    fg = make_art.glyph(1024, background=False, inset=0.15)
    bg = make_art.gradient(432, 432).convert('RGBA')
    for name, scale in DENSITIES.items():
        d = os.path.join(RES, f'mipmap-{name}')
        os.makedirs(d, exist_ok=True)
        legacy = round(48 * scale)
        big.resize((legacy, legacy), Image.LANCZOS).save(os.path.join(d, 'ic_launcher.png'))
        round_icon = big.resize((legacy, legacy), Image.LANCZOS)
        m = Image.new('L', round_icon.size, 0)
        from PIL import ImageDraw
        ImageDraw.Draw(m).ellipse([0, 0, legacy - 1, legacy - 1], fill=255)
        r = Image.new('RGBA', round_icon.size, (0, 0, 0, 0))
        r.paste(make_art.glyph(legacy, full_bleed=True), (0, 0), m)
        r.save(os.path.join(d, 'ic_launcher_round.png'))
        adaptive = round(108 * scale)
        fg.resize((adaptive, adaptive), Image.LANCZOS).save(os.path.join(d, 'ic_launcher_foreground.png'))
        bg.resize((adaptive, adaptive), Image.LANCZOS).save(os.path.join(d, 'ic_launcher_background.png'))
        sd = os.path.join(RES, f'drawable-{name}')
        os.makedirs(sd, exist_ok=True)
        stat_icon(round(24 * scale)).save(os.path.join(sd, 'ic_stat_dailylife.png'))

    # Adaptive icon: gradient background layer + white mark foreground.
    for v in ('mipmap-anydpi-v26',):
        d = os.path.join(RES, v)
        os.makedirs(d, exist_ok=True)
        xml = ('<?xml version="1.0" encoding="utf-8"?>\n'
               '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
               '    <background android:drawable="@mipmap/ic_launcher_background"/>\n'
               '    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n'
               '    <monochrome android:drawable="@mipmap/ic_launcher_foreground"/>\n'
               '</adaptive-icon>\n')
        for n in ('ic_launcher.xml', 'ic_launcher_round.xml'):
            open(os.path.join(d, n), 'w').write(xml)

    # Replace the template's Capacitor-logo splash images with DailyLife's, same sizes.
    for path in glob.glob(os.path.join(RES, '**', 'splash.png'), recursive=True):
        w, h = Image.open(path).size
        img = Image.new('RGB', (w, h), DARK)
        side = int(min(w, h) * 0.28)
        mark = make_art.glyph(side)
        img.paste(mark, ((w - side) // 2, (h - side) // 2), mark)
        img.save(path)

    # Exact reminder times (a reminders app may use USE_EXACT_ALARM) and notifications.
    manifest = os.path.join(HERE, 'android', 'app', 'src', 'main', 'AndroidManifest.xml')
    text = open(manifest, encoding='utf-8').read()
    perms = ['android.permission.POST_NOTIFICATIONS', 'android.permission.USE_EXACT_ALARM',
             'android.permission.RECEIVE_BOOT_COMPLETED']
    add = ''.join(f'    <uses-permission android:name="{p}" />\n' for p in perms if p not in text)
    text = text.replace('</manifest>', add + '</manifest>')
    open(manifest, 'w', encoding='utf-8').write(text)

    # Version shown in Android settings; versionCode must grow with every release.
    major, minor, patch = (int(x) for x in (VERSION.split('.') + ['0', '0'])[:3])
    gradle = os.path.join(HERE, 'android', 'app', 'build.gradle')
    text = open(gradle, encoding='utf-8').read()
    text = re.sub(r'versionCode \d+', f'versionCode {major * 10000 + minor * 100 + patch}', text)
    text = re.sub(r'versionName "[^"]*"', f'versionName "{VERSION}"', text)
    open(gradle, 'w', encoding='utf-8').write(text)
    print('android project prepared for', VERSION)


if __name__ == '__main__':
    {'www': www, 'android': android}[sys.argv[1]]()
