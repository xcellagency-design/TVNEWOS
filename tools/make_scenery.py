"""Draws the scenes in img/ as a sky plus six ridge layers each, so the app can
move them at different speeds. Needs numpy and Pillow.
Run from the project folder: python3 tools/make_scenery.py [scene names]"""
import sys
from multiprocessing import Pool

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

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
    'xmas': ([(0, '#071527'), (.32, '#12344f'), (.52, '#3f6d82'), (.66, '#d9a77c')],
             '#cfe0ea', '#a9c3d3', '#0a1d26', (1.36, .20, .026, '#fff6e6', .30)),
    'newyear': ([(0, '#07060f'), (.32, '#1a1233'), (.52, '#472247'), (.66, '#a85a4c')],
                '#7d4153', '#3a2140', '#07060f', (.90, .60, .0, '#ffcf86', .50)),
}
BULBS = ['#ff4d4d', '#ffc94d', '#4dd17a', '#5ab4ff']


def lamp(layer, x, y, r, colour):                  # a point of light with a soft halo
    halo = Image.new('RGBA', layer.size, tuple(int(c) for c in rgb(colour)) + (0,))
    ImageDraw.Draw(halo).ellipse([x - r * 3, y - r * 3, x + r * 3, y + r * 3], fill=tuple(int(c) for c in rgb(colour)) + (150,))
    box = (int(x - r * 8), int(y - r * 8), int(x + r * 8), int(y + r * 8))
    layer.alpha_composite(halo.crop(box).filter(ImageFilter.GaussianBlur(r * 1.6)), (max(0, box[0]), max(0, box[1])),
                          (max(0, -box[0]), max(0, -box[1])))
    pale = tuple(int(c * .6 + 255 * .4) for c in rgb(colour))
    ImageDraw.Draw(layer).ellipse([x - r, y - r, x + r, y + r], fill=pale + (255,))


def christmas_tree(layer):
    rng, d = np.random.default_rng(3), ImageDraw.Draw(layer)
    cx, top, base = X0 + 1060, 502, 772
    for i in range(6):                             # tiers, bottom first, each with snow along its edge
        y1 = base - i * 40
        half = 92 - i * 13
        y0 = y1 - 84 if i < 5 else top + 6
        edge = [(cx + half * k / 4, y1 + (7 if k % 2 else -3)) for k in range(-4, 5)]
        shade = tuple(int(c) for c in rgb('#123a33') * (1 + i * .05))
        d.polygon([(cx, y0)] + edge[::-1], fill=shade + (255,))
        d.line(edge, fill=(226, 238, 244, 255), width=5, joint='curve')
        for k in range(5 - i // 2):
            u = rng.uniform(-.78, .78)
            lamp(layer, cx + u * half * .85, y1 - 14 - (1 - abs(u)) * rng.uniform(4, 34), 4.2, BULBS[rng.integers(4)])
    lamp(layer, cx, top + 2, 8, '#ffe08a')
    star = [(cx + (17 if k % 2 == 0 else 7) * np.sin(k * np.pi / 5), top - (17 if k % 2 == 0 else 7) * np.cos(k * np.pi / 5)) for k in range(10)]
    ImageDraw.Draw(layer).polygon(star, fill=(255, 238, 178, 255))


def skyline(ground):                               # rooftops as a height for every column, and the lit windows
    rng, line, lit, x = np.random.default_rng(8), ground.copy(), [], 0
    while x < w:
        wide = int(rng.uniform(34, 86) * SS)
        tall = rng.uniform(24, 74) + (56 * rng.random() if rng.random() < .3 else 0)
        roof = max(ground[min(x + wide // 2, w - 1)] - tall / 1080, .478)
        line[x:x + wide] = np.minimum(line[x:x + wide], roof)
        if tall > 84:                             # a spire
            m = x + wide // 2
            line[m - 3:m + 3] = roof - .034
        for wy in np.arange(roof * 1080 + 12, 700, 13):
            for wx in range(x // SS + 7, (x + wide) // SS - 9, 11):
                if rng.random() < .34:
                    lit.append((wx, wy, rng.uniform(.35, 1)))
        x += wide + int(rng.uniform(0, 14) * SS)
    return line, lit


def scene(name):
    stops, haze, far, near, (lx, ly, lr, lc, glow) = SCENES[name]
    rng = np.random.default_rng(11)
    pos = [s[0] for s in stops]
    cols = np.array([rgb(s[1]) for s in stops])
    img = np.stack([np.interp(yy[:, 0], pos, cols[:, c]) for c in range(3)], 1)[:, None, :]
    img = np.repeat(img, w, 1).astype(np.float32)
    dist = np.sqrt((xx - lx) ** 2 + (yy - ly) ** 2)
    if name in ('night', 'xmas', 'newyear'):
        for _ in range(420):
            sx, sy = rng.integers(2, w - 3), int(rng.uniform(0, .52) ** 1.1 * h)
            r, b = rng.choice([1, 1, 2]), rng.uniform(.2, .95) * (1 - sy / h * 1.4)
            img[sy:sy + r + 1, sx:sx + r + 1] += (235 - img[sy:sy + r + 1, sx:sx + r + 1]) * b
    g = (np.exp(-dist * 3.2) * glow)[..., None]
    img += (rgb(lc) - img) * g
    if lr:
        disc = np.clip((lr - dist) * h / 2, 0, 1)
        img += (rgb(lc) - img) * disc[..., None]
    small(img).save('img/%s-sky.webp' % name, quality=82, method=6)      # grain.png on top hides banding
    flat = small(img)
    # top strip of the overcast sky, fading out: it hides rain and snow behind the text
    grey, much = ((16, 22, 36), .6) if name in ('night', 'xmas', 'newyear') else ((74, 82, 102), .62)
    strip = np.asarray(flat.crop((0, 0, W, 250)), np.float32)
    strip = strip * (1 - much) + np.array(grey) * much
    fade = np.clip((250 - np.arange(250)) / 95, 0, 1)
    fade = np.repeat((fade * fade * (3 - 2 * fade) * 255)[:, None], W, 1)
    Image.fromarray(np.dstack([strip, fade]).astype(np.uint8)).save('img/%s-lid.webp' % name, quality=70, method=6)
    rng = np.random.default_rng(4)
    layers = 6
    for i in range(layers):
        t = i / (layers - 1)
        ground = .555 + .265 * t ** 1.15 + noise(rng, 3 + i, 7 - i // 2, .48) * (.055 - .018 * t)
        line, lit = ground, []
        if i >= 3:
            line = trees(rng, ground, [.022, .042, .085][i - 3], [1000, 700, 260][i - 3])
        if name == 'newyear' and i == 1:
            line, lit = skyline(ground)
        px = 1080 * SS
        alpha = np.clip((yy - line[None, :]) * px, 0, 1)[..., None]
        col = rgb(far) + (rgb(near) - rgb(far)) * t ** .8
        depth = np.clip((yy - ground[None, :]) / .20, 0, 1)[..., None]
        body = col + (rgb(haze) - col) * depth * .55 * (1 - t) ** .9
        # low light catching the crest of each ridge, strongest under the sun or moon
        rim = np.exp(-np.clip(yy - line[None, :], 0, 1) * 1080 / 5) * np.exp(-np.abs(xx - lx) * 1.3)
        body = body + (rgb(lc) - body) * (rim * glow * .55 * (1 - t))[..., None]
        if name == 'xmas':                         # snow lying on every crest and treetop
            snow = np.exp(-np.clip(yy - line[None, :], 0, 1) * 1080 / (7 if i < 3 else 4))[..., None]
            body = body + (rgb('#eef6fa') - body) * snow * (.95 - .4 * t)
        layer = small(np.concatenate([body, alpha * 255], 2))
        if lit:
            glass = ImageDraw.Draw(layer)
            for wx, wy, b in lit:
                c = tuple(int(v) for v in rgb('#3a2140') + (rgb('#ffd38a') - rgb('#3a2140')) * b)
                glass.rectangle([wx, wy, wx + 4, wy + 6], fill=c + (255,))
        if name == 'xmas' and i == 3:
            christmas_tree(layer)
        flat.paste(layer.convert('RGB'), (0, 0), layer)
        layer.crop((0, TOP, W, H)).save('img/%s-%d.webp' % (name, i), quality=62, method=6,
                                             alpha_quality=100 if (name, i) == ('xmas', 3) else 70)
    return flat


def small(a):
    a = a.reshape(H, SS, W, SS, -1).mean((1, 3))
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def string_of_lights():                            # two sets of bulbs, so they can blink in turn
    k2, size = 2, (3840, 240)                      # drawn at twice the size for smooth edges
    bulbs = [Image.new('RGBA', size, (0, 0, 0, 0)) for _ in range(2)]
    wire, n = Image.new('RGBA', size, (52, 84, 78, 0)), 0
    for k in range(6):
        pts = [((k * 320 + u * 320) * k2, (6 + 4 * 40 * u * (1 - u)) * k2) for u in np.linspace(0, 1, 33)]
        ImageDraw.Draw(wire).line(pts, fill=(52, 84, 78, 255), width=5, joint='curve')
        for x, y in pts[2:-1:5]:
            lamp(bulbs[n % 2], x, y + 10 * k2, 7 * k2, BULBS[n % 4])
            n += 1
    wire.alpha_composite(bulbs[0])
    for i, im in enumerate([wire, bulbs[1]]):
        im.resize((1920, 120), Image.LANCZOS).save('img/xmas-lights-%d.webp' % i, quality=60, method=6)


def firework(i, colour, tip):
    rng, size = np.random.default_rng(20 + i), 560
    big = Image.new('RGBA', (size * 2, size * 2), tuple(int(c) for c in rgb(colour)) + (0,))
    d = ImageDraw.Draw(big)
    for ring, count in ((1, 46), (.62, 28)):
        for k in range(count):
            a, reach = (k + rng.uniform(-.3, .3)) / count * 2 * np.pi, size * .9 * ring * rng.uniform(.82, 1)
            for u in np.linspace(.22, 1, 60):      # each spark falls a little as it flies
                x, y = size + np.cos(a) * reach * u, size + np.sin(a) * reach * u + 70 * u * u
                r = 1 + 3.4 * u
                c = rgb(colour) + (rgb(tip) - rgb(colour)) * u ** 3
                d.ellipse([x - r, y - r, x + r, y + r], fill=tuple(int(v) for v in c) + (int(30 + 225 * u ** 1.6),))
    glow = big.filter(ImageFilter.GaussianBlur(9))
    glow.alpha_composite(big)
    glow.resize((360, 360), Image.LANCZOS).save('img/firework-%d.webp' % i, quality=45, method=6, alpha_quality=75)


if __name__ == '__main__':
    names = sys.argv[1:] or list(SCENES)
    with Pool(4) as pool:
        pics = dict(zip(names, pool.map(scene, names)))
    if 'xmas' in names:
        string_of_lights()
    if 'newyear' in names:
        for i, c in enumerate([('#ffb648', '#fff3cf'), ('#ff5d73', '#ffe3dd'), ('#6fc3ff', '#eefaff')]):
            firework(i, *c)
    grain = np.random.default_rng(1).normal(0, 1, (128, 128))
    grain = np.dstack([np.where(grain > 0, 255, 0)] * 3 + [np.clip(np.abs(grain) * 2.2, 0, 6)])
    Image.fromarray(grain.astype(np.uint8)).save('img/grain.png', optimize=True)
    if 'dusk' in names:
        pics['dusk'].crop((1000, 180, 1800, 980)).resize((512, 512), Image.LANCZOS).quantize(96).save('icon.png', optimize=True)
