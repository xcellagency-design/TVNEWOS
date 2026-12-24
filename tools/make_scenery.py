"""Draws the four scenes in img/ as a sky plus six ridge layers each, so the app can
move them at different speeds. Needs numpy and Pillow.
Run from the project folder: python3 tools/make_scenery.py"""
from multiprocessing import Pool

import numpy as np
from PIL import Image

W, H, SS = 2200, 1180, 2          # wider and taller than the screen, so the camera can move
X0, TOP = 140, 470                # left bleed; first row kept in the ridge layers
w, h = W * SS, H * SS
yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
yy /= 1080 * SS
xx = (xx / SS - X0) / 1080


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
        t = size * rng.uniform(.45, 1.15) * 1080 * SS
        half = max(3, int(t * .2))
        a, b = max(0, c - half), min(w, c + half)
        d = np.abs(px[a:b] - c) / half
        d = np.clip(d + .10 * np.sin(d * 26), 0, 1)
        top[a:b] = np.minimum(top[a:b], line[c] - t / (1080 * SS) * (1 - d))
    return top


# sky stops (position, colour), haze, far ridge, near ridge, light (x, y, radius, colour, glow)
SCENES = {
    'dawn': ([(0, '#2c3f66'), (.30, '#7d7793'), (.50, '#cf8f86'), (.66, '#eeb48c')],
             '#eebf9f', '#b98c93', '#171527', (1.22, .535, .030, '#fff1d6', .75)),
    'day': ([(0, '#14547f'), (.30, '#2f7fa3'), (.52, '#5fa5b8'), (.68, '#a5cdcb')],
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
    img += np.random.default_rng(1).normal(0, 2.4, (h, w, 1))      # hides banding on the panel
    small(img).save('img/%s-sky.jpg' % name, quality=88, optimize=True)
    flat = small(img)
    # top strip of the overcast sky, fading out: it hides rain and snow behind the text
    grey, much = ((16, 22, 36), .6) if name == 'night' else ((74, 82, 102), .62)
    strip = np.asarray(flat.crop((0, 0, W, 250)), np.float32)
    strip = strip * (1 - much) + np.array(grey) * much
    fade = np.clip((250 - np.arange(250)) / 95, 0, 1)
    fade = np.repeat((fade * fade * (3 - 2 * fade) * 255)[:, None], W, 1)
    Image.fromarray(np.dstack([strip, fade]).astype(np.uint8)).save('img/%s-lid.webp' % name, quality=88, method=4)
    rng = np.random.default_rng(4)
    layers = 6
    for i in range(layers):
        t = i / (layers - 1)
        ground = .555 + .265 * t ** 1.15 + noise(rng, 3 + i, 7 - i // 2, .48) * (.055 - .018 * t)
        line = ground
        if i >= 3:
            line = trees(rng, ground, [.022, .042, .085][i - 3], [1000, 700, 260][i - 3])
        px = 1080 * SS
        alpha = np.clip((yy - line[None, :]) * px, 0, 1)[..., None]
        col = rgb(far) + (rgb(near) - rgb(far)) * t ** .8
        depth = np.clip((yy - ground[None, :]) / .20, 0, 1)[..., None]
        body = col + (rgb(haze) - col) * depth * .55 * (1 - t) ** .9
        # low light catching the crest of each ridge, strongest under the sun or moon
        rim = np.exp(-np.clip(yy - line[None, :], 0, 1) * 1080 / 5) * np.exp(-np.abs(xx - lx) * 1.3)
        body = body + (rgb(lc) - body) * (rim * glow * .55 * (1 - t))[..., None]
        layer = small(np.concatenate([body, alpha * 255], 2))
        flat.paste(layer.convert('RGB'), (0, 0), layer)
        layer.crop((0, TOP, W, H)).save('img/%s-%d.webp' % (name, i), quality=86, method=4)
    return flat


def small(a):
    a = a.reshape(H, SS, W, SS, -1).mean((1, 3))
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


if __name__ == '__main__':
    with Pool(4) as pool:
        pics = dict(zip(SCENES, pool.map(scene, SCENES)))
    pics['dusk'].crop((1000, 180, 1800, 980)).resize((512, 512), Image.LANCZOS).save('icon.png')
