"""Draws the four background scenes in img/. Needs numpy and Pillow.
Run from the project folder: python3 tools/make_scenery.py"""
import numpy as np
from PIL import Image

W, H, SS = 1920, 1080, 2
w, h = W * SS, H * SS
yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
yy /= h
xx = xx / w * (W / H)


def rgb(s):
    return np.array([int(s[i:i + 2], 16) for i in (1, 3, 5)], np.float32)


def noise(rng, cells, octaves, rough=.5):
    out, amp, x = np.zeros(w), 1., np.linspace(0, 1, w)
    for o in range(octaves):
        n = cells * 2 ** o
        p = rng.uniform(-1, 1, n + 2)
        t = x * n
        i = t.astype(int)
        f = t - i
        f = f * f * (3 - 2 * f)
        out += amp * (p[i] * (1 - f) + p[i + 1] * f)
        amp *= rough
    return out


def trees(rng, line, size, count):
    top, px = line.copy(), np.arange(w)
    for c in rng.integers(0, w, count):
        t = size * rng.uniform(.45, 1.15) * h
        half = max(3, int(t * .2))
        a, b = max(0, c - half), min(w, c + half)
        d = np.abs(px[a:b] - c) / half
        d = np.clip(d + .10 * np.sin(d * 26), 0, 1)
        top[a:b] = np.minimum(top[a:b], line[c] - t / h * (1 - d))
    return top


# sky stops (position, colour), haze, far ridge, near ridge, light (x, y, radius, colour, glow)
SCENES = {
    'dawn': ([(0, '#2c3f66'), (.30, '#7d7793'), (.50, '#dba490'), (.66, '#f6d3a8')],
             '#eebf9f', '#b98c93', '#171527', (1.22, .535, .030, '#fff1d6', .75)),
    'day': ([(0, '#14547f'), (.30, '#3f8fae'), (.52, '#97c6cb'), (.68, '#dbe8d8')],
            '#c3dcd6', '#7fb0b2', '#0a2325', (1.36, .16, .0, '#fffbe8', .45)),
    'dusk': ([(0, '#171b3f'), (.28, '#4d2f5d'), (.47, '#b4505a'), (.64, '#f59b58')],
             '#dd7c58', '#8d4560', '#120c1e', (1.22, .575, .034, '#ffd79a', .85)),
    'night': ([(0, '#040a1a'), (.35, '#0c1d38'), (.68, '#2a4a63')],
              '#27455c', '#1c3650', '#03060d', (1.36, .20, .026, '#eef3f7', .30)),
}


def scene(name):
    stops, haze, far, near, (lx, ly, lr, lc, glow) = SCENES[name]
    rng = np.random.default_rng(11)
    pos = [s[0] for s in stops]
    cols = np.array([rgb(s[1]) for s in stops])
    img = np.stack([np.interp(yy[:, 0], pos, cols[:, c]) for c in range(3)], 1)[:, None, :]
    img = np.repeat(img, w, 1).astype(np.float32)
    dist = np.sqrt((xx - lx) ** 2 + (yy - ly) ** 2)
    if name == 'night':
        for _ in range(420):
            sx, sy = rng.integers(2, w - 3), int(rng.uniform(0, .52) ** 1.1 * h)
            r, b = rng.choice([1, 1, 2]), rng.uniform(.2, .95) * (1 - sy / h * 1.4)
            img[sy:sy + r + 1, sx:sx + r + 1] += (235 - img[sy:sy + r + 1, sx:sx + r + 1]) * b
    g = (np.exp(-dist * 3.2) * glow)[..., None]
    img += (rgb(lc) - img) * g
    if lr:
        disc = np.clip((lr - dist) * h / 2, 0, 1)
        img += (rgb(lc) - img) * disc[..., None]
    rng = np.random.default_rng(4)
    layers = 6
    for i in range(layers):
        t = i / (layers - 1)
        line = .53 + .29 * t ** 1.15 + noise(rng, 3 + i, 7 - i // 2, .48) * (.055 - .018 * t)
        if i >= 3:
            line = trees(rng, line, [.022, .042, .085][i - 3], [900, 620, 230][i - 3])
        mask = np.clip((yy - line[None, :]) * h, 0, 1)[..., None]
        col = rgb(far) + (rgb(near) - rgb(far)) * t ** .8
        depth = np.clip((yy - line[None, :]) / .20, 0, 1)[..., None]
        body = col + (rgb(haze) - col) * depth * .55 * (1 - t) ** .9
        img = img * (1 - mask) + body * mask
    img = img.reshape(H, SS, W, SS, 3).mean((1, 3))
    img += np.random.default_rng(1).normal(0, 1.3, (H, W, 1))      # hides banding on the panel
    out = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
    out.save('img/%s.jpg' % name, quality=88, optimize=True)
    return out


for n in SCENES:
    pic = scene(n)
    if n == 'dusk':
        pic.crop((960, 180, 1760, 980)).resize((512, 512), Image.LANCZOS).save('icon.png')
