"""Draws the tiling cloud, mist, rain and snow textures in img/. Needs numpy and Pillow.
Run from the project folder: python3 tools/make_weather.py"""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

rng = np.random.default_rng(5)


def smooth(w, h, cx, cy):
    """Value noise that repeats every w pixels across."""
    g = rng.uniform(0, 1, (cy + 2, cx))
    x, y = np.arange(w) * cx / w, np.arange(h) * cy / h
    xi, yi = x.astype(int), y.astype(int)
    fx, fy = x - xi, (y - yi)[:, None]
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    a, b = g[yi][:, xi % cx], g[yi][:, (xi + 1) % cx]
    c, d = g[yi + 1][:, xi % cx], g[yi + 1][:, (xi + 1) % cx]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def fbm(w, h, cx, cy, n):
    return sum(smooth(w, h, cx * 2 ** o, cy * 2 ** o) * .5 ** o for o in range(n)) / (2 - .5 ** (n - 1))


def save(rgb, alpha, name):
    a = np.dstack([rgb, alpha * 255])
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    if im.width == 1920:                           # soft shapes: stored at half size, the CSS scales them up
        im = im.resize((960, im.height // 2), Image.LANCZOS)
    im.save('img/%s.webp' % name, quality=60, method=6, alpha_quality=60)


def clouds(name, lo, w=1920, h=520):
    n = fbm(w, h, 5, 4, 6)
    y = np.linspace(0, 1, h)[:, None]
    env = np.clip(y / .3, 0, 1) * np.clip((1 - y) / .45, 0, 1)
    a = np.clip((n - lo) / .22, 0, 1) * env
    a = a * a * (3 - 2 * a)
    light = np.clip((n - np.roll(n, -16, 0)) * -4 + .5, 0, 1)[..., None]      # lit from above
    save(np.array([72, 80, 104]) * (1 - light) + np.array([168, 172, 190]) * light, a * .85, name)


clouds('clouds-few', .56)
clouds('clouds-many', .43)

n = fbm(1920, 300, 4, 2, 4)
y = np.linspace(0, 1, 300)[:, None]
save(np.ones((300, 1920, 3)) * [205, 212, 220], np.sin(np.pi * y) ** 1.5 * np.clip(n * 1.5 - .25, 0, 1) * .8, 'mist')


def tile(name, count, draw_one, blur, size=960):
    im = Image.new('L', (size * 2, size * 2))
    d = ImageDraw.Draw(im)
    for _ in range(count):
        x, y = rng.uniform(0, size * 2, 2)
        s, v = rng.uniform(.6, 1), int(rng.uniform(110, 235))
        for ox in (-2 * size, 0, 2 * size):
            for oy in (-2 * size, 0, 2 * size):
                draw_one(d, x + ox, y + oy, s, v)
    a = np.asarray(im.filter(ImageFilter.GaussianBlur(blur)).resize((size, size), Image.LANCZOS)) / 255.
    save(np.ones((size, size, 3)) * 255, a, name)


def flake(r):
    return lambda d, x, y, s, v: d.ellipse([x - r * s, y - r * s, x + r * s, y + r * s], fill=v)


def drop(n, w):
    return lambda d, x, y, s, v: d.line([x, y, x - n * s * .12, y + n * s], fill=int(v * .6), width=w)


tile('snow-near', 70, flake(11), 5)
tile('snow-far', 330, flake(5), 1.6)
tile('rain-near', 110, drop(150, 4), 1)
tile('rain-far', 330, drop(70, 2), .6)
