"""Draws the DailyLife icon and installer artwork with Pillow.

Writes icons/icon-192.png, icon-512.png, apple-touch-icon.png, maskable-512.png,
desktop/icon.ico, desktop/icon.png (Linux), desktop/tray.png and the installer
wizard images in desktop/installer/. Run: python desktop/make_art.py
"""

import os

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DESK = os.path.join(ROOT, 'desktop')
TOP, BOTTOM = (79, 124, 255), (139, 92, 246)   # blue -> violet
SUN = (255, 184, 77)


def gradient(w, h, a=TOP, b=BOTTOM):
    """Diagonal gradient from top-left (a) to bottom-right (b)."""
    img = Image.new('RGB', (w, h))
    px = img.load()
    for y in range(h):
        for x in range(w):
            t = (x / w + y / h) / 2
            px[x, y] = tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))
    return img


def glyph(size, full_bleed=False, background=True, inset=None):
    """The mark: a check inside a ring, with a small sun dot. Returns RGBA.
    background=False draws only the white mark and sun (Android adaptive icon foreground)."""
    s = size * 4  # draw large, scale down for smooth edges
    img = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    bg = gradient(s, s)
    mask = Image.new('L', (s, s), 0)
    md = ImageDraw.Draw(mask)
    if full_bleed:
        md.rectangle([0, 0, s, s], fill=255)
    else:
        md.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.23), fill=255)
    if background:
        img.paste(bg, (0, 0), mask)
        # Soft top highlight for depth.
        hl = Image.new('L', (s, s), 0)
        ImageDraw.Draw(hl).ellipse([-s * 0.3, -s * 0.85, s * 1.3, s * 0.42], fill=46)
        hl = ImageChops.multiply(hl.filter(ImageFilter.GaussianBlur(s * 0.04)), mask)
        img.paste(Image.new('RGBA', (s, s), (255, 255, 255, 255)), (0, 0), hl)
    else:
        mask = Image.new('L', (s, s), 255)

    d = ImageDraw.Draw(img)
    if inset is None:
        inset = 0.12 if full_bleed else 0  # maskable icons keep content in the safe zone
    c = s / 2
    r = s * (0.30 - inset * 0.5)
    w = int(s * 0.055)
    # Ring with a gap at the top-right, where the sun sits.
    d.arc([c - r, c - r, c + r, c + r], start=-20, end=290, fill='white', width=w)
    # Check mark.
    k = r / 0.30 / s
    pts = [(c - s * 0.13 * k, c + s * 0.005 * k), (c - s * 0.03 * k, c + s * 0.10 * k),
           (c + s * 0.15 * k, c - s * 0.10 * k)]
    d.line(pts, fill='white', width=int(w * 1.15), joint='curve')
    for p in (pts[0], pts[2]):
        d.ellipse([p[0] - w * 0.57, p[1] - w * 0.57, p[0] + w * 0.57, p[1] + w * 0.57], fill='white')
    # Sun dot.
    sr = s * 0.075 * (r / (s * 0.30))
    sx, sy = c + r * 0.80, c - r * 0.80
    glow = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse([sx - sr * 2, sy - sr * 2, sx + sr * 2, sy + sr * 2], fill=SUN + (110,))
    glow = glow.filter(ImageFilter.GaussianBlur(sr * 0.7))
    img = Image.alpha_composite(img, Image.composite(glow, Image.new('RGBA', (s, s)), mask))
    ImageDraw.Draw(img).ellipse([sx - sr, sy - sr, sx + sr, sy + sr], fill=SUN)
    return img.resize((size, size), Image.LANCZOS)


def wizard_side(w, h):
    """Tall left-hand image on the installer's welcome and finish pages."""
    img = gradient(w, h, TOP, BOTTOM).convert('RGBA')
    d = ImageDraw.Draw(img)
    for i, a in enumerate((26, 18, 12)):   # faint rings for texture
        rr = w * (0.9 + i * 0.45)
        d.ellipse([w * 0.5 - rr, h * 0.86 - rr, w * 0.5 + rr, h * 0.86 + rr],
                  outline=(255, 255, 255, a), width=max(2, w // 60))
    mark = glyph(int(w * 0.62))
    img.alpha_composite(mark, (int((w - mark.width) / 2), int(h * 0.16)))
    return img.convert('RGB')


def main():
    icons = os.path.join(ROOT, 'icons')
    big = glyph(1024)
    for name, size in (('icon-192.png', 192), ('icon-512.png', 512), ('apple-touch-icon.png', 180)):
        big.resize((size, size), Image.LANCZOS).save(os.path.join(icons, name))
    glyph(512, full_bleed=True).save(os.path.join(icons, 'maskable-512.png'))

    big.save(os.path.join(DESK, 'icon.ico'),
             sizes=[(16, 16), (20, 20), (24, 24), (32, 32), (40, 40), (48, 48), (64, 64), (128, 128), (256, 256)])
    big.resize((256, 256), Image.LANCZOS).save(os.path.join(DESK, 'icon.png'))
    big.resize((64, 64), Image.LANCZOS).save(os.path.join(DESK, 'tray.png'))

    inst = os.path.join(DESK, 'installer')
    os.makedirs(inst, exist_ok=True)
    for scale in (1, 2):
        wizard_side(164 * scale, 314 * scale).save(os.path.join(inst, f'wizard-{scale}x.bmp'))
        small = Image.new('RGB', (55 * scale, 58 * scale), 'white')
        m = glyph(50 * scale)
        small.paste(m, ((small.width - m.width) // 2, (small.height - m.height) // 2), m)
        small.save(os.path.join(inst, f'small-{scale}x.bmp'))
    print('art written')


if __name__ == '__main__':
    main()
