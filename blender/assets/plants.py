"""Everything that grows by the river. Each rule gives one plant at one level of detail (0 near, 2 far)."""

import math
import random

import numpy as np

from kit import UP, Crown, Tree, foliage, smooth, unit


def araucaria(seed, level):
    """Bare trunk and a parasol: whorls that bend down, turn up at the end and carry the leaves there."""
    r = random.Random(seed)
    H = 12.6 * r.uniform(0.96, 1.05)
    spread = 4.9 * r.uniform(0.93, 1.08)
    low = 0.62 + r.uniform(-0.03, 0.03)
    tree = Tree(seed * 31 + 7, H, H * 0.78, (spread, spread, H * 0.25))
    sides, wood = ((8, 6), (6, 4), (4, 2), (3, 2))[level]
    lean = r.uniform(-0.35, 0.35)
    tree.trunk(H * 0.97, np.linspace(0.40, 0.07, wood) * (1 + 0.45 * (np.arange(wood) == 0)), sides, (0.055, 0.045, 0.040), (0.150, 0.125, 0.108), lean)
    dark, light = (0.020, 0.052, 0.028), (0.126, 0.204, 0.066)
    whorls, arms, tufts, sprigs, size = ((6, 9, 3, 7, 1.0), (5, 7, 2, 4, 1.45), (3, 6, 1, 3, 2.35), (2, 7, 1, 1, 4.6))[level]
    for w in range(whorls):
        u = w / (whorls - 1)
        z = H * (low + (0.985 - low) * u**0.92)
        # Widest a third of the way up, closing into a dome.
        length = spread * (0.80 + 0.20 * math.sin(min(1, u / 0.35) * math.pi / 2)) * (1 - u**2.3) ** 0.60 + 0.35
        n = max(3, round(arms * (1 - 0.45 * u)))
        turn = r.uniform(0, math.tau)
        for k in range(n):
            a = turn + math.tau * k / n + r.uniform(-0.16, 0.16)
            L = length * r.uniform(0.86, 1.10)
            out = np.array((math.cos(a), math.sin(a), 0))
            foot = np.array((lean * u, 0, z + r.uniform(-0.16, 0.16)))
            droop = (0.20 - 0.34 * u) * L

            def curve(t):
                return foot + out * L * t + UP * (-droop * math.sin(t * math.pi * 0.62) + 0.30 * L * t**3.2)

            # The wood is two straight pieces, and the leaves sit on them, out to the last tuft.
            elbow, end = curve(0.52), curve(0.98)

            def arm(t):
                return foot + (elbow - foot) * (t / 0.52) if t < 0.52 else elbow + (end - elbow) * ((t - 0.52) / 0.46)

            if level < 2:
                tree.bough([foot, elbow, end], 0.10, 0.045, (0.06, 0.05, 0.04), (0.05, 0.07, 0.035), flat=level == 1)
            for j in range(tufts):
                t = 1.0 if tufts == 1 else 0.50 + 0.47 * j / (tufts - 1)
                if tufts == 1:
                    t = 0.72
                p = arm(t)
                ahead = unit(arm(min(1, t + 0.05)) - arm(t - 0.05))
                across = unit(np.cross(ahead, UP))
                big = (0.78 + 0.34 * t) * size * r.uniform(0.88, 1.12)
                for s in range(sprigs):
                    # A fan open to the sides and up, like a paw.
                    f = (s / (sprigs - 1) - 0.5) * 2 if sprigs > 1 else 0
                    d = ahead * (1 - 0.35 * abs(f)) + across * f * 1.05 + UP * (0.34 + 0.38 * (1 - abs(f)) + r.uniform(-0.12, 0.12))
                    tree.blade(p - ahead * 0.22 * size, d, 1.30 * big, 0.27 * big * size**0.35, dark, light, fold=0.30, roll=f * 0.5)
    crown = (5, 3, 2, 2)[level]
    for k in range(crown):
        a = math.tau * k / crown + 0.4
        tree.blade(np.array((lean, 0, H * 0.94)), np.array((math.cos(a) * 0.62, math.sin(a) * 0.62, 1.0)), 1.25 * size**0.5, 0.52 * size**0.7, dark, light)
    return tree


def pine(seed, level):
    """A tall cone of boughs that hang and spread like hands, open enough to see through."""
    r = random.Random(seed)
    H = 11.8 * r.uniform(0.95, 1.06)
    spread = 2.75 * r.uniform(0.92, 1.10)
    low = 0.13 + r.uniform(-0.01, 0.03)
    tree = Tree(seed * 17 + 3, H, H * 0.40, (spread, spread, H * 0.60))
    sides, wood = ((7, 5), (5, 3), (3, 2), (3, 2))[level]
    lean = r.uniform(-0.2, 0.2)
    tree.trunk(H * 0.96, np.linspace(0.27, 0.03, wood) * (1 + 0.40 * (np.arange(wood) == 0)), sides, (0.034, 0.026, 0.020), (0.074, 0.054, 0.040), lean)
    dark, light = (0.018, 0.046, 0.026), (0.104, 0.182, 0.064)
    whorls, arms, sprigs, size = ((18, 10, 6, 1.0), (11, 7, 4, 1.45), (7, 5, 2, 2.2), (4, 4, 1, 3.6))[level]
    for w in range(whorls):
        u = w / whorls
        z = H * (low + (0.97 - low) * u)
        # Uneven tiers: a perfect cone looks like a toy.
        length = (spread * (1 - u) ** 0.86 + 0.34) * r.uniform(0.86, 1.10)
        n = max(3, round(arms * (1 - 0.52 * u)))
        turn = r.uniform(0, math.tau)
        for k in range(n):
            a = turn + math.tau * k / n + r.uniform(-0.22, 0.22)
            L = length * r.uniform(0.80, 1.14)
            out = np.array((math.cos(a), math.sin(a), 0))
            across = np.array((-out[1], out[0], 0))
            foot = np.array((lean * u, 0, z + r.uniform(-0.34, 0.34)))
            slope = 0.42 - 0.62 * u + r.uniform(-0.08, 0.08)

            def arm(t):
                return foot + out * L * t + UP * (-slope * L * t + 0.20 * L * t**3)

            for j in range(sprigs):
                if j == 0:
                    tree.blade(arm(0.12), arm(1.0) - arm(0.12), L * 0.94, 0.62 * size * (0.45 + 0.40 * L / spread), dark, light, fold=0.34, wide=0.46)
                    continue
                side = 1 if j % 2 else -1
                t = 0.26 + 0.52 * (j - 1) / max(1, sprigs - 1)
                ahead = unit(arm(t + 0.05) - arm(t - 0.05))
                d = ahead + across * side * r.uniform(0.62, 0.92) - UP * 0.12
                tree.blade(arm(t), d, L * (0.62 - 0.30 * t) * size**0.35, 0.46 * size * (0.5 + 0.4 * L / spread), dark, light, fold=0.30, roll=side * 0.25)
    tip = (4, 3, 2, 1)[level]
    for k in range(tip):
        a = math.tau * k / tip
        tree.blade(np.array((lean, 0, H * 0.90)), np.array((math.cos(a) * 0.30, math.sin(a) * 0.30, 1.0)), 1.15, 0.36 * size**0.5, dark, light)
    return tree


def puffs(r, count, ring, size, low=-0.5, high=0.75):
    """Puffs spread around a crown, in the space where the crown is a unit sphere."""
    out = []
    for i in range(count):
        z = low + (high - low) * (i + 0.5) / count + r.uniform(-0.08, 0.08)
        a = i * 2.399963 + r.uniform(-0.4, 0.4)
        flat = ring * math.sqrt(max(0.05, 1 - z * z)) * r.uniform(0.85, 1.12)
        out.append((math.cos(a) * flat, math.sin(a) * flat, z * ring * 1.05, size * r.uniform(0.85, 1.15)))
    return out


def limb(tree, points, r0, r1, dark, light, level):
    tree.bough([np.array(p, float) for p in points], r0, r1, dark, light, flat=level > 0)


# How bright the skin of a crown is: dim under its leaves, and like them once they are gone
CORE = (0.62, 0.70, 0.95, 1.30)


def poplar(seed, level):
    """The Lombardy poplar of the central valley: a tall flame, leaves pointing up."""
    r = random.Random(seed)
    H = 13.7 * r.uniform(0.95, 1.05)
    w = 1.62 * r.uniform(0.90, 1.12)
    tree = Tree(seed * 13 + 5, H, H * 0.52, (w, w, H * 0.47))
    lean = r.uniform(-0.25, 0.25)
    tree.trunk(H * 0.5, np.linspace(0.24, 0.10, (4, 3, 2, 2)[level]) * 1.0, (7, 5, 3, 3)[level], (0.10, 0.095, 0.075), (0.21, 0.20, 0.16), lean * 0.4)
    # Narrow at the foot, widest at two fifths, a loose tip
    bumps = [(r.uniform(-0.30, 0.30), r.uniform(-0.30, 0.30), z, s) for z, s in ((-0.62, 0.40), (-0.36, 0.56), (-0.08, 0.60), (0.20, 0.54), (0.46, 0.44), (0.70, 0.31))]
    crown = Crown((lean * 0.5, 0, H * 0.53), (w, w, H * 0.47), bumps, base=0.40)
    dark, light = (0.026, 0.060, 0.014), (0.190, 0.275, 0.062)
    skin, leaves, size = ((2, 640, 1.0), (1, 165, 1.55), (0, 34, 2.6), (0, 0, 1.0))[level]
    foliage(tree, crown, r, skin, leaves, 0.92 * size, 0.40 * size, 0.72, dark, light, spread=0.30, floor=-0.9, core=CORE[level])
    return tree


def peumo(seed, level):
    """An evergreen dome, dense and dark, that almost touches the ground."""
    r = random.Random(seed)
    H = 8.9 * r.uniform(0.94, 1.06)
    w = 3.25 * r.uniform(0.92, 1.10)
    tree = Tree(seed * 19 + 1, H, H * 0.54, (w, w, H * 0.46))
    tree.trunk(H * 0.42, np.linspace(0.32, 0.18, (4, 3, 2, 2)[level]), (7, 5, 3, 3)[level], (0.050, 0.040, 0.030), (0.120, 0.098, 0.074), 0.1)
    crown = Crown((0, 0, H * 0.55), (w, w * r.uniform(0.86, 1.0), H * 0.45), puffs(r, 11, 0.56, 0.47), base=0.62)
    dark, light = (0.012, 0.036, 0.014), (0.080, 0.165, 0.044)
    skin, leaves, size = ((2, 680, 1.0), (1, 165, 1.55), (0, 36, 2.5), (0, 0, 1.0))[level]
    foliage(tree, crown, r, skin, leaves, 0.78 * size, 0.46 * size, 0.16, dark, light, core=CORE[level])
    return tree


def quillay(seed, level):
    """Grey-green clouds of leaves held apart by bare limbs. The sky shows between them."""
    r = random.Random(seed)
    H = 10.1 * r.uniform(0.95, 1.05)
    tree = Tree(seed * 23 + 9, H, H * 0.64, (3.7, 3.7, H * 0.36))
    bark, pale = (0.070, 0.058, 0.046), (0.175, 0.150, 0.120)
    fork = np.array((r.uniform(-0.3, 0.3), r.uniform(-0.3, 0.3), H * 0.30))
    tree.trunk(H * 0.36, np.linspace(0.34, 0.20, (4, 3, 2, 2)[level]), (7, 5, 3, 3)[level], bark, pale, 0.15)
    count = 5
    turn = r.uniform(0, math.tau)
    clouds = []
    for i in range(count):
        a = turn + i * math.tau / (count - 1) + r.uniform(-0.3, 0.3)
        top = i == count - 1
        out = 0.35 if top else r.uniform(1.75, 2.45)
        z = H * (0.83 if top else 0.50 + 0.085 * (i % 3) + r.uniform(-0.03, 0.03))
        size = r.uniform(1.0, 1.18) * (1.02 if top else 0.92)
        clouds.append((np.array((math.cos(a) * out, math.sin(a) * out, z)), size))
    dark, light = (0.034, 0.055, 0.026), (0.190, 0.232, 0.118)
    skin, leaves, size = ((1, 122, 1.0), (0, 36, 1.55), (0, 5, 2.4), (0, 0, 1.0))[level]
    for c, k in (clouds, clouds, clouds[:2] + clouds[-1:], [(np.array((0, 0, H * 0.68)), 1.9)])[level]:
        if level < 2:
            limb(tree, (fork, fork * 0.45 + c * 0.55 - UP * 0.25, c), 0.15, 0.06, bark, pale, level)
        grow = 1.0 if level < 2 else 1.28
        crown = Crown(c, (1.75 * k * grow, 1.75 * k * grow, 1.12 * k * grow), puffs(r, 5, 0.52, 0.50, -0.35, 0.65), base=0.58)
        foliage(tree, crown, r, skin, leaves, 0.66 * size, 0.40 * size, 0.10, dark, light, core=CORE[level])
    return tree


SOIL = 0.52  # the river plants the small ones this deep


def scrub(seed, level):
    """Matorral: a low bush of small stiff leaves."""
    r = random.Random(seed)
    tree = Tree(seed * 7 + 2, 1.7, SOIL + 0.70, (1.02, 1.02, 0.80))
    crown = Crown((0, 0, SOIL + 0.66), (1.0, 0.92, 0.78), puffs(r, 6, 0.55, 0.48, -0.2, 0.7), base=0.55)
    dark, light = (0.030, 0.048, 0.016), (0.200, 0.225, 0.080)
    skin, leaves, size = ((1, 88, 1.0), (0, 20, 1.45), (0, 0, 1.0))[level]
    foliage(tree, crown, r, skin, leaves, 0.36 * size, 0.20 * size, 0.28, dark, light, core=0.62 if level < 2 else 1.25)
    return tree


def chagual(seed, level):
    """Puya of the dry slopes: a rosette of long grey blades."""
    r = random.Random(seed)
    tree = Tree(seed * 7 + 4, 1.5, SOIL + 0.2, (1.1, 1.1, 1.2))
    dark, light = (0.050, 0.072, 0.044), (0.255, 0.300, 0.205)
    count, wide = ((104, 0.085), (30, 0.17), (7, 0.44))[level]
    for i in range(count):
        u = (i + 0.5) / count
        a = i * 2.399963 + r.uniform(-0.2, 0.2)
        rise = 0.10 + 1.45 * u**1.3
        d = np.array((math.cos(a), math.sin(a), rise))
        L = (1.12 - 0.22 * u) * r.uniform(0.82, 1.12)
        tree.blade(np.array((math.cos(a) * 0.05, math.sin(a) * 0.05, SOIL - 0.04)), d, L, wide, dark, light, fold=0.35, wide=0.22)
    return tree


def coiron(seed, level):
    """Bunch grass of the Andes: straw on top, green at the foot."""
    r = random.Random(seed)
    tree = Tree(seed * 5 + 1, 0.95, SOIL + 0.1, (0.62, 0.62, 0.95))
    dark, light = (0.070, 0.084, 0.026), (0.430, 0.385, 0.165)
    count, wide = ((26, 0.075), (9, 0.16), (3, 0.42))[level]
    for i in range(count):
        a = i * 2.399963 + r.uniform(-0.3, 0.3)
        out = 0.16 + 0.62 * ((i + 0.5) / count) ** 0.7
        d = np.array((math.cos(a) * out, math.sin(a) * out, 1.0))
        foot = np.array((math.cos(a), math.sin(a), 0)) * 0.10 * out + UP * (SOIL - 0.05)
        tree.blade(foot, d, r.uniform(0.62, 1.0), wide, dark, light, fold=0.2, wide=0.30, roll=r.uniform(-0.5, 0.5))
    return tree


def rush(seed, level):
    """Totora and junco: straight stems at the water's edge, some with a brown head."""
    r = random.Random(seed)
    tree = Tree(seed * 5 + 3, 1.62, SOIL + 0.3, (0.55, 0.55, 1.5))
    dark, light = (0.034, 0.062, 0.018), (0.210, 0.265, 0.082)
    count, wide = ((22, 0.055), (8, 0.13), (3, 0.36))[level]
    for i in range(count):
        a = i * 2.399963 + r.uniform(-0.3, 0.3)
        out = 0.06 + 0.24 * ((i + 0.5) / count)
        d = np.array((math.cos(a) * out, math.sin(a) * out, 1.0))
        foot = np.array((math.cos(a), math.sin(a), 0)) * r.uniform(0.02, 0.30) + UP * (SOIL - 0.05)
        L = r.uniform(1.05, 1.62)
        tree.blade(foot, d, L, wide, dark, light, fold=0.15, wide=0.40, roll=r.uniform(-1, 1))
        if level == 0 and i % 7 == 3:
            tip = foot + unit(d) * L * 0.90
            tree.blade(tip, d, 0.24, 0.085, (0.060, 0.030, 0.014), (0.120, 0.064, 0.030), fold=0.0, wide=0.5)
    return tree
