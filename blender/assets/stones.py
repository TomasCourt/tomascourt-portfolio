"""Rock, crags and driftwood. A stone is what is left when planes cut a sphere; the light does the rest."""

import json
import math
import random
from pathlib import Path

import bpy
import numpy as np

from kit import UP, Tree, ico, mix, smooth, unit


def lattice(seed):
    """Smooth value noise over three dimensions, always the same for a seed."""
    table = np.random.RandomState(seed).rand(4096)

    def noise(p):
        p = np.atleast_2d(p)
        i = np.floor(p).astype(int)
        f = p - i
        f = f * f * (3 - 2 * f)
        total = np.zeros(len(p))
        for dx in (0, 1):
            for dy in (0, 1):
                for dz in (0, 1):
                    w = np.abs(1 - dx - f[:, 0]) * np.abs(1 - dy - f[:, 1]) * np.abs(1 - dz - f[:, 2])
                    key = ((i[:, 0] + dx) * 73856093 ^ (i[:, 1] + dy) * 19349663 ^ (i[:, 2] + dz) * 83492791) & 4095
                    total += w * table[key]
        return total

    return noise


def reduce(verts, faces, triangles):
    """Fewer triangles, same shape, with Blender's own collapse."""
    if len(faces) <= triangles:
        return np.array(verts), [tuple(f) for f in faces]
    mesh = bpy.data.meshes.new("stone")
    mesh.from_pydata([tuple(map(float, v)) for v in verts], [], [tuple(map(int, f)) for f in faces])
    obj = bpy.data.objects.new("stone", mesh)
    bpy.context.scene.collection.objects.link(obj)
    mod = obj.modifiers.new("fewer", "DECIMATE")
    mod.ratio = triangles / len(faces)
    done = obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    done.calc_loop_triangles()
    out = np.array([v.co[:] for v in done.vertices]), [tuple(t.vertices) for t in done.loop_triangles]
    bpy.data.objects.remove(obj)
    bpy.data.meshes.remove(mesh)
    return out


def creased(shape, verts, faces, paint, angle):
    """Adds a mesh with its edges: sharp ones split, soft ones shared."""
    verts = np.asarray(verts)
    tri = verts[np.array(faces)]
    flat = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    area = np.linalg.norm(flat, axis=1)
    flat = flat / np.maximum(area, 1e-9)[:, None]
    around = [[] for _ in verts]
    for f, face in enumerate(faces):
        for v in face:
            around[v].append(f)
    limit = math.cos(math.radians(angle))
    made = {}
    for f, face in enumerate(faces):
        if area[f] < 1e-9:
            continue
        ids = []
        for v in face:
            group = tuple(g for g in around[v] if float(np.dot(flat[g], flat[f])) >= limit)
            normal = unit(sum(flat[g] * area[g] for g in group))
            key = (v, tuple(np.round(normal, 3)))
            if key not in made:
                made[key] = shape.vertex(verts[v], normal, paint(verts[v], normal))
            ids.append(made[key])
        shape.faces.append(tuple(ids))


GRANITE = (np.array((0.070, 0.066, 0.064)), np.array((0.290, 0.268, 0.236)))
SLATE = (np.array((0.048, 0.050, 0.056)), np.array((0.215, 0.208, 0.196)))


def mineral(noise, tones, low, high, moss=0.5):
    """Stone lit by its own shape: dark at the foot, pale on the shoulders, lichen and moss on top."""
    dark, light = tones

    def paint(p, n):
        height = smooth(low, high, float(p[2]))
        grain = float(noise(p * 2.3 + 7)[0])
        patch = float(noise(p * 0.9 + 31)[0])
        c = mix(dark, light, 0.18 + 0.46 * height + 0.34 * grain)
        c = c * (0.80 + 0.32 * max(0.0, float(n[2])))
        # Iron stains run in bands
        c = mix(c, c * np.array((1.32, 1.02, 0.74)), smooth(0.52, 0.78, patch) * 0.75)
        green = smooth(0.35, 0.80, float(n[2])) * smooth(0.40, 0.62, float(noise(p * 1.6 + 53)[0])) * moss
        return mix(c, np.array((0.085, 0.112, 0.036)), green)

    return paint


def cut(seed, planes, level, depth=(0.66, 0.98), upright=0.0):
    """Directions of a sphere and how far each one goes before a plane stops it."""
    r = np.random.RandomState(seed)
    dirs, faces = ico(level)
    normals = r.normal(size=(planes, 3))
    normals[:, 2] *= 1 - upright
    normals /= np.linalg.norm(normals, axis=1)[:, None]
    reach = r.uniform(*depth, size=planes)
    far = reach / np.maximum(dirs @ normals.T, 1e-3)
    # A soft minimum rounds the edges the way water and frost do
    k = 46.0
    radius = -np.log(np.exp(-k * np.minimum(far, 1.6)).sum(1) + math.exp(-k * 1.16)) / k
    return dirs, faces, radius


def boulder(seed, size, budget, planes=24, angle=24, rough=0.07, tones=GRANITE, moss=0.55, bottom=-0.22):
    noise = lattice(seed)
    dirs, faces, radius = cut(seed, planes, 4)
    p = dirs * radius[:, None]
    p = p * (1 + rough * (noise(p * 3.1) - 0.5))[:, None]
    low, high = p.min(0), p.max(0)
    p = (p - (low + high) / 2) / (high - low) * np.array(size)
    p[:, 2] += size[2] / 2 + bottom
    shape = Tree(seed, size[2], 0, (1, 1, 1))
    creased(shape, *reduce(p, faces, budget), mineral(noise, tones, bottom, bottom + size[2], moss), angle)
    return shape


def rock(seed, level):
    size = {31: (2.6, 1.9, 1.55), 47: (2.2, 2.1, 1.28), 58: (2.9, 1.6, 1.15)}[seed]
    return boulder(seed, size, (480, 140, 36)[level], angle=(24, 28, 40)[level])


def quay(seed, level):
    """Rounder: the river has worked on it."""
    return boulder(seed, (2.25, 1.85, 1.25), (420, 130, 36)[level], planes=16, angle=(34, 40, 60)[level], rough=0.10, tones=SLATE, moss=0.30, bottom=-0.35)


def crag(seed, level):
    """An outcrop: blocks of one tilted bed, split along straight joints and worn at the corners."""
    r = np.random.RandomState(seed)
    noise = lattice(seed)
    dirs, faces = ico(5)
    dip, face = math.radians(r.uniform(7, 13)), r.uniform(0, math.tau)
    axis = np.array((math.cos(face), math.sin(face), 0))
    c, k = math.cos(dip), np.array(((0, 0, axis[1]), (0, 0, -axis[0]), (-axis[1], axis[0], 0)))
    lean = np.eye(3) + math.sin(dip) * k + (1 - c) * (k @ k)
    far = np.full(len(dirs), 0.42)
    for i in range(11):
        a = i * 2.399963 + r.uniform(-0.3, 0.3)
        out = 0.60 * math.sqrt((i + 0.4) / 11)
        half = np.array((r.uniform(0.24, 0.44), r.uniform(0.20, 0.36), 1.0))
        top = (0.98 - 0.72 * out) * r.uniform(0.62, 1.05)
        turn = face + r.choice((0, math.pi / 2)) + r.uniform(-0.12, 0.12)
        spin = np.array(((math.cos(turn), -math.sin(turn), 0), (math.sin(turn), math.cos(turn), 0), (0, 0, 1)))
        frame = lean @ spin
        centre = np.array((math.cos(a) * out, math.sin(a) * out * 0.8, top - 1.0))
        d, o = dirs @ frame, -(centre @ frame)
        with np.errstate(divide="ignore", invalid="ignore"):
            t0, t1 = (-half - o) / d, (half - o) / d
        enter, leave = np.minimum(t0, t1).max(1), np.maximum(t0, t1).min(1)
        far = np.maximum(far, np.where((leave > enter) & (leave > 0), leave, 0))
    p = dirs * far[:, None]
    # Bedding: thin grooves at one height across every block
    bed = (p @ lean)[:, 2] * 7.0 + 0.4 * noise(p * 1.3)
    groove = np.exp(-(((bed - np.round(bed)) / 0.13) ** 2))
    p[:, :2] *= (1 - 0.055 * groove)[:, None]
    p = p + dirs * (0.045 * (noise(p * 5.0) - 0.5))[:, None]
    p[:, 2] = np.maximum(p[:, 2], -0.55)
    low, high = p.min(0), p.max(0)
    size = np.array((2.95, 2.36, 1.60))
    p = (p - (low + high) / 2) / (high - low) * size
    p[:, 2] += size[2] / 2 - 0.62
    shape = Tree(seed, size[2], 0, (1, 1, 1))
    creased(shape, *reduce(p, faces, (820, 290, 84)[level]), mineral(noise, GRANITE, -0.55, 0.95, 0.35), (26, 30, 42)[level])
    return shape


def log(seed, level):
    """A trunk the river left behind, bleached and split at the ends."""
    r = random.Random(seed)
    noise = lattice(seed)
    sides, rings = ((9, 7), (6, 3), (4, 2))[level]
    base, L = 0.52 + 0.30, 3.6
    verts, faces = [], []
    for i in range(rings):
        t = i / (rings - 1)
        centre = np.array((L * (t - 0.5), 0.16 * math.sin(t * 3.4), base - 0.05 + 0.10 * math.sin(t * 2.2 + 1)))
        radius = 0.33 - 0.12 * t + 0.03 * math.sin(t * 9)
        for k in range(sides):
            a = math.tau * k / sides
            jag = (r.uniform(-0.16, 0.16) if i in (0, rings - 1) and level < 2 else 0)
            verts.append(centre + np.array((jag, math.cos(a) * radius, math.sin(a) * radius)) * (1, r.uniform(0.9, 1.1), r.uniform(0.9, 1.1)))
    for i in range(rings - 1):
        for k in range(sides):
            a, b = i * sides + k, i * sides + (k + 1) % sides
            faces += [(a, b, b + sides), (a, b + sides, a + sides)]
    for i, order in ((0, -1), (rings - 1, 1)):
        c = len(verts)
        verts.append(np.mean(verts[i * sides:(i + 1) * sides], axis=0) - np.array((0.05 * order, 0, 0)))
        for k in range(sides):
            a, b = i * sides + k, i * sides + (k + 1) % sides
            faces.append((a, b, c) if order > 0 else (b, a, c))
    # Broken branches
    for t, a, reach in ((0.30, 1.1, 0.62), (0.58, 2.3, 0.48), (0.76, 0.6, 0.36))[: (3, 1, 0)[level]]:
        foot = np.array((L * (t - 0.5), math.cos(a) * 0.20, base + math.sin(a) * 0.20))
        d = unit(np.array((0.5, math.cos(a), math.sin(a))))
        side = unit(np.cross(d, (1, 0, 0)))
        up = np.cross(side, d)
        c = len(verts)
        for k in range(4):
            b = math.tau * k / 4
            verts.append(foot + (side * math.cos(b) + up * math.sin(b)) * 0.085)
        verts.append(foot + d * reach)
        faces += [(c + k, c + (k + 1) % 4, c + 4) for k in range(4)]

    def paint(p, n):
        grain = float(noise(np.array((p[0] * 1.2, p[1] * 9, p[2] * 9)))[0])
        c = mix((0.085, 0.066, 0.050), (0.315, 0.268, 0.212), 0.15 + 0.55 * smooth(-0.6, 0.9, float(n[2])) + 0.30 * grain)
        return mix(c, np.array((0.085, 0.112, 0.036)), 0.55 * smooth(0.55, 0.95, float(n[2])) * smooth(0.45, 0.65, float(noise(p * 1.4 + 9)[0])))

    shape = Tree(seed, 1.1, 0, (1, 1, 1))
    creased(shape, verts, faces, paint, 52)
    return shape


def headland(seed, level):
    """The rock under the lighthouse, one skin over the ground of the site: tilted beds that break
    along two sets of joints, in blocks of several metres and then of one or two."""
    site = json.loads((Path(__file__).parent / "headland.json").read_text())
    rows, columns = site["rows"], site["columns"]
    grid = np.array(site["grid"]).reshape(rows, columns, 3)
    noise = lattice(seed)
    r = np.random.RandomState(seed)

    fine = 4  # samples per step of the site
    a = np.linspace(0, rows - 1, (rows - 1) * fine + 1)
    b = np.linspace(0, columns - 1, (columns - 1) * fine + 1)
    i, j = np.minimum(a.astype(int), rows - 2), np.minimum(b.astype(int), columns - 2)
    fa, fb = (a - i)[:, None, None], (b - j)[None, :, None]
    P = ((grid[i][:, j] * (1 - fb) + grid[i][:, j + 1] * fb) * (1 - fa) + (grid[i + 1][:, j] * (1 - fb) + grid[i + 1][:, j + 1] * fb) * fa)
    n, m = P.shape[:2]
    x, ground, z = P[..., 0].ravel(), P[..., 1].ravel(), P[..., 2].ravel()
    flat = np.c_[x, z]

    def blocks(size, turn, jitter, salt):
        """Cells of a brick wall seen from above: an id for each sample and the middle of its cell."""
        c, s = math.cos(turn), math.sin(turn)
        u = (x * c + z * s + jitter * (noise(np.c_[flat * 0.11, np.full(len(x), salt)]) - 0.5)) / size[0]
        v = (-x * s + z * c + jitter * (noise(np.c_[flat * 0.11, np.full(len(x), salt + 9.0)]) - 0.5)) / size[1]
        row = np.floor(v)
        u = u + 0.5 * (row % 2) + 0.31 * row
        cell = np.floor(u)
        key = ((cell * 92821 + row * 68917 + salt * 31) % 4093).astype(int)
        return key, cell, row

    strike = 0.55
    big, bc, br = blocks((9.5, 5.6), strike, 7.0, 3)
    small, sc, sr = blocks((3.1, 1.9), strike + 0.12, 2.6, 17)
    chance = r.rand(4096)

    # Each block stands at the height of the ground in its middle, on beds that dip to the sea.
    def middle(key, cell, row):
        ids = np.unique(np.c_[cell, row], axis=0, return_inverse=True)[1].ravel()
        count = np.bincount(ids)
        return (np.bincount(ids, ground) / count)[ids], (np.bincount(ids, x) / count)[ids], (np.bincount(ids, z) / count)[ids]

    dip = np.array((0.10, 0.17))
    h, mx, mz = middle(big, bc, br)
    top = h + (x - mx) * dip[0] + (z - mz) * dip[1] + (chance[big] - 0.35) * 2.6
    h2, sx, sz = middle(small, sc, sr)
    top = 0.60 * top + 0.40 * (h2 + (x - sx) * dip[0] + (z - sz) * dip[1]) + (chance[(small + 911) % 4096] - 0.4) * 1.15

    # Where the ground is gentle the grass covers it
    H = ground.reshape(n, m)
    X, Z = P[..., 0], P[..., 2]
    da = np.hypot(np.gradient(X, axis=0), np.gradient(Z, axis=0))
    db = np.hypot(np.gradient(X, axis=1), np.gradient(Z, axis=1))
    slope = np.hypot(np.gradient(H, axis=0) / da, np.gradient(H, axis=1) / db)
    for _ in range(6):
        slope = (slope + np.roll(slope, 1, 0) + np.roll(slope, -1, 0) + np.roll(slope, 1, 1) + np.roll(slope, -1, 1)) / 5
    patch = noise(np.c_[flat * 0.13, np.full(len(x), 5.5)])
    bare = np.array([smooth(0.24, 0.52, s) for s in slope.ravel() + (patch - 0.5) * 0.30])
    site_edge = np.array([smooth(6.5, 11.0, math.hypot(p, q)) * smooth(4.0, 8.0, math.hypot(p - 5.8, q - 2.8)) for p, q in flat])
    bare = bare * site_edge
    # Fades into the ground at the border of the model
    ia, ib = np.meshgrid(np.arange(n), np.arange(m), indexing="ij")
    rim = np.minimum(np.minimum(ia, n - 1 - ia), np.minimum(ib, m - 1 - ib)).ravel() / fine
    bare = bare * np.clip(rim / 5.0, 0, 1)
    y = np.where(bare > 0, np.maximum(top, ground - 0.2) * bare + (ground - 1.6) * (1 - bare), ground - 1.6)
    y = y + 0.22 * (noise(np.c_[flat * 0.9, y * 0.4]) - 0.5) * bare

    verts = np.c_[x, -z, y]  # Blender's z is up
    hidden = (y < ground - 0.35) | (y < site["water"] - 2.6)
    faces = []
    for p in range(n - 1):
        for q in range(m - 1):
            c = (p * m + q, p * m + q + 1, (p + 1) * m + q + 1, (p + 1) * m + q)
            if hidden[list(c)].all():
                continue
            # The shorter diagonal follows the edges of the blocks
            if abs(y[c[0]] - y[c[2]]) < abs(y[c[1]] - y[c[3]]):
                faces += [(c[0], c[1], c[2]), (c[0], c[2], c[3])]
            else:
                faces += [(c[0], c[1], c[3]), (c[1], c[2], c[3])]
    used = np.unique(np.array(faces))
    swap = np.zeros(len(verts), int)
    swap[used] = np.arange(len(used))
    verts, faces = verts[used], [tuple(swap[list(f)]) for f in faces]
    a0, b0, c0 = verts[faces[0][0]], verts[faces[0][1]], verts[faces[0][2]]
    if np.cross(b0 - a0, c0 - a0)[2] < 0:
        faces = [(f[0], f[2], f[1]) for f in faces]

    stone = mineral(noise, GRANITE, site["water"], 1.0, 0.45)

    def paint(p, n):
        c = stone(p * np.array((0.35, 0.35, 1.0)), n)
        above = float(p[2]) - site["water"]
        # Black where the swell reaches, a pale line of salt above it
        c = c * (1 - 0.62 * (1 - smooth(0.6, 3.2, above + 1.2 * float(noise(p * 0.3)[0]))))
        return mix(c, c * 1.35, smooth(2.6, 3.6, above) * (1 - smooth(3.8, 5.6, above)) * 0.6)

    shape = Tree(seed, 20, 0, (1, 1, 1))
    creased(shape, *reduce(verts, faces, (8900, 2450)[level]), paint, (24, 28)[level])
    return shape
