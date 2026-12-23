"""Shared tools for the river's models: shapes, crowns, stones, the binary pack and contact sheets."""

import gzip
import math
import random
import struct

import bpy
import numpy as np

UP = np.array((0.0, 0.0, 1.0))


def unit(v):
    return v / max(1e-9, float(np.linalg.norm(v)))


def mix(a, b, t):
    return np.asarray(a) * (1 - t) + np.asarray(b) * t


def smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


class Tree:
    """Triangles with a colour, a soft normal and how much the wind moves each vertex."""

    def __init__(self, seed, height, centre, reach):
        self.rnd = random.Random(seed)
        self.height = height
        self.centre = np.array((0.0, 0.0, centre))  # of the crown
        self.reach = np.array(reach)
        self.verts, self.normals, self.colors, self.sway, self.faces = [], [], [], [], []

    def vertex(self, p, normal, color, sway=0.0):
        self.verts.append(p)
        self.normals.append(unit(normal))
        self.colors.append(np.clip(color, 0, 1))
        self.sway.append(sway)
        return len(self.verts) - 1

    def trunk(self, top, radii, sides, dark, light, lean=0.0):
        rings = []
        for i, r in enumerate(radii):
            t = i / (len(radii) - 1)
            z = top * t ** 1.25
            c = np.array((lean * t * t, 0.4 * lean * math.sin(t * 2.4), z))
            ring = []
            for k in range(sides):
                a = 2 * math.pi * (k + 0.5 * (i % 2)) / sides
                d = np.array((math.cos(a), math.sin(a), 0))
                # Bark in vertical plates, and moss on the south side.
                tone = mix(dark, light, self.rnd.uniform(0.1, 0.9)) * (0.62 + 0.38 * t)
                ring.append(self.vertex(c + d * r * self.rnd.uniform(0.93, 1.07), d, tone))
            rings.append(ring)
        for a, b in zip(rings, rings[1:]):
            for k in range(sides):
                n = (k + 1) % sides
                self.faces += [(a[k], a[n], b[n]), (a[k], b[n], b[k])]

    def shade(self, p):
        """Light that reaches a point of the crown: little inside and below, all at the rim."""
        q = (p - self.centre) / self.reach
        rim = smooth(0.25, 1.0, float(np.linalg.norm(q)))
        return (0.34 + 0.66 * rim) * (0.74 + 0.26 * smooth(-0.9, 0.6, float(q[2])))

    def soft(self, p, along, crown=0.62):
        out = unit((p - self.centre) / self.reach**2)
        return unit(out * crown + UP * 0.34 + along * 0.22)

    def blade(self, base, direction, length, width, dark, light, fold=0.25, wide=0.38, roll=0.0):
        """A kite folded along its rib: two triangles that read as a sprig from any side."""
        d = unit(direction)
        side = np.cross(d, UP)
        side = unit(side) if np.linalg.norm(side) > 0.05 else np.array((1.0, 0, 0))
        lift = np.cross(side, d)
        side, lift = side * math.cos(roll) + lift * math.sin(roll), lift * math.cos(roll) - side * math.sin(roll)
        mid = base + d * length * wide
        points = (base, mid + side * width / 2 - lift * width * fold, base + d * length, mid - side * width / 2 - lift * width * fold)
        tone = self.rnd.uniform(0.86, 1.14)
        ids = []
        for p, t in zip(points, (0.0, 0.42, 1.0, 0.42)):
            sway = min(1.0, float(np.linalg.norm(p[:2])) / float(self.reach[0]) * 0.8 + 0.2 * t)
            ids.append(self.vertex(p, self.soft(p, d), mix(dark, light, t) * self.shade(p) * tone, sway))
        a, b, c, e = ids
        self.faces += [(a, b, c), (a, c, e)]

    def bough(self, points, r0, r1, dark, light, flat=False):
        """The wood under the sprigs: a strip with a triangular section, or an upright ribbon where it is small on screen."""
        angles = (math.pi / 2, -math.pi / 2) if flat else (math.pi / 2, math.pi * 7 / 6, math.pi * 11 / 6)
        rings = []
        for i, p in enumerate(points):
            d = unit(points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)])
            s = unit(np.cross(d, UP))
            u = np.cross(s, d)
            r = r0 + (r1 - r0) * i / (len(points) - 1)
            tone = mix(dark, light, i / (len(points) - 1)) * (0.5 + 0.5 * self.shade(p))
            rings.append([self.vertex(p + (s * math.cos(a) + u * math.sin(a)) * r, s * math.cos(a) + u * math.sin(a), tone, 0.2)
                          for a in angles])
        for a, b in zip(rings, rings[1:]):
            for k in range(1 if flat else 3):
                n = (k + 1) % len(angles)
                self.faces += [(a[k], a[n], b[n]), (a[k], b[n], b[k])]


def ico(level):
    """Unit sphere made of even triangles."""
    g = (1 + 5**0.5) / 2
    verts = [unit(np.array(v, float)) for v in (
        (-1, g, 0), (1, g, 0), (-1, -g, 0), (1, -g, 0), (0, -1, g), (0, 1, g),
        (0, -1, -g), (0, 1, -g), (g, 0, -1), (g, 0, 1), (-g, 0, -1), (-g, 0, 1))]
    faces = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6),
             (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    for _ in range(level):
        middle, finer = {}, []

        def between(i, j):
            key = (min(i, j), max(i, j))
            if key not in middle:
                middle[key] = len(verts)
                verts.append(unit(verts[i] + verts[j]))
            return middle[key]

        for i, j, k in faces:
            ij, jk, ki = between(i, j), between(j, k), between(k, i)
            finer += [(i, ij, ki), (j, jk, ij), (k, ki, jk), (ij, jk, ki)]
        faces = finer
    return np.array(verts), faces


class Crown:
    """A mass of leaves: rounded puffs joined in one skin, so nothing is drawn inside it."""

    def __init__(self, centre, reach, puffs, base=0.55):
        self.centre, self.reach = np.array(centre, float), np.array(reach, float)
        self.puffs = [(np.zeros(3), base)] + [(np.array(p[:3], float), p[3]) for p in puffs]

    def at(self, d):
        """Where the ray that leaves the centre along d comes out: distance, crease and normal."""
        exits = []
        for q, r in self.puffs:
            along = float(np.dot(d, q))
            disc = along * along - float(np.dot(q, q)) + r * r
            exits.append((along + math.sqrt(disc) if disc > 0 else 0.0, q, r))
        exits.sort(key=lambda e: -e[0])
        far, q, r = exits[0]
        crease = smooth(0.0, 0.20, far - exits[1][0]) if len(exits) > 1 else 1.0
        normal = unit(((d * far - q) / r) / self.reach)
        return far, crease, normal


def foliage(tree, crown, rnd, skin, leaves, length, width, lift, dark, light, spread=0.55, core=0.62, floor=-0.75):
    """The skin of a crown and the leaves that break its edge."""

    def tone(d, far, crease):
        z = float(d[2] * far)
        return (0.34 + 0.46 * smooth(-0.85, 0.75, z)) + 0.30 * crease * smooth(-0.6, 0.2, z)

    def sway(p):
        return min(1.0, 0.25 + 0.75 * float(np.linalg.norm(p[:2])) / max(0.6, float(tree.reach[0])))

    dirs, faces = ico(skin)
    ids = []
    for d in dirs:
        far, crease, normal = crown.at(d)
        p = crown.centre + crown.reach * d * far * 0.93 * rnd.uniform(0.95, 1.05)
        ids.append(tree.vertex(p, normal + UP * 0.22, mix(dark, light, 0.30) * tone(d, far, crease) * core * rnd.uniform(0.92, 1.08), sway(p) * 0.8))
    tree.faces += [(ids[i], ids[j], ids[k]) for i, j, k in faces]
    for i in range(leaves):
        # Even over the sphere, then shaken
        z = 1 - 2 * (i + 0.5) / leaves
        a = i * 2.399963 + rnd.uniform(-0.35, 0.35)
        z = max(-1.0, min(1.0, z + rnd.uniform(-0.05, 0.05)))
        if z < floor and rnd.random() < 0.7:
            z = -z * rnd.uniform(0.2, 1.0)
        flat = math.sqrt(max(0.0, 1 - z * z))
        d = np.array((math.cos(a) * flat, math.sin(a) * flat, z))
        far, crease, normal = crown.at(d)
        p = crown.centre + crown.reach * d * far * rnd.uniform(0.86, 0.98)
        side = unit(np.cross(normal, UP) + 1e-3)
        over = np.cross(side, normal)
        turn = rnd.uniform(0, math.tau)
        along = unit(side * math.cos(turn) + over * math.sin(turn))
        way = unit(along * (1 - lift) + UP * lift * 1.6 + normal * spread)
        scale = rnd.uniform(0.75, 1.25)
        light_here = tone(d, far, crease)
        first = len(tree.verts)
        tree.blade(p, way, length * scale, width * scale, dark, light, fold=rnd.uniform(0.10, 0.30), wide=0.46, roll=rnd.uniform(-0.6, 0.6))
        # Shaded as part of the mass, not as single leaves
        for v, t in zip(range(first, first + 4), (0.0, 0.42, 1.0, 0.42)):
            tree.normals[v] = unit(normal + UP * 0.22 + way * 0.18)
            tree.colors[v] = np.clip(mix(dark, light, 0.35 + 0.65 * t) * light_here * rnd.uniform(0.94, 1.06), 0, 1)
            tree.sway[v] = sway(p)


def write(shapes, path):
    """RNAT 2: a gzip stream. Header: name, bounds and counts of each mesh. Then the vertices of all of
    them as differences, one plane per byte, which is what makes them compress."""
    head, planes = [b"RNAT", struct.pack("<HH", 2, len(shapes))], [[] for _ in range(3 * 2 + 3 + 4)]
    order = []
    for name, t in shapes.items():
        # Blender's z is up and three's is y.
        turn = lambda v: np.asarray(v)[:, (0, 2, 1)] * (1, 1, -1)
        pos, normal = turn(t.verts), turn(t.normals)
        low, size = pos.min(0), np.maximum(np.ptp(pos, axis=0), 1e-6)
        color = np.sqrt(np.asarray(t.colors))  # finer steps in the dark tones
        grid = np.round((pos - low) / size * 4095).astype(int)
        lean = np.round(normal * 31).astype(int)
        tint = np.round(np.c_[color, t.sway] * (63, 63, 63, 31)).astype(int)
        key = name.encode()
        head.append(struct.pack("<B", len(key)) + key + struct.pack("<6f2I", *low, *size, len(pos), len(t.faces) * 3))
        for i, column in enumerate(np.c_[grid, lean, tint].T):
            step = np.diff(column, prepend=0)
            step = np.where(step < 0, -2 * step - 1, 2 * step)  # small numbers stay small
            if i < 3:
                planes[i * 2].append((step & 255).astype("u1"))
                planes[i * 2 + 1].append((step >> 8).astype("u1"))
            else:
                planes[3 + i].append(step.astype("u1"))
        step = np.diff(np.asarray(t.faces).ravel(), prepend=0)
        order.append(np.where(step < 0, -2 * step - 1, 2 * step).astype("<u2"))
    index = np.concatenate(order)
    body = b"".join(np.concatenate(p).tobytes() for p in planes) + (index & 255).astype("u1").tobytes() + (index >> 8).astype("u1").tobytes()
    path.write_bytes(gzip.compress(b"".join(head) + body, 9, mtime=0))
    return path.stat().st_size


def mesh_object(name, tree, material):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in tree.verts], [], tree.faces)
    layer = mesh.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    layer.data.foreach_set("color", np.c_[np.asarray(tree.colors), np.ones(len(tree.verts))].astype("f4").ravel())
    mesh.shade_smooth()
    mesh.normals_split_custom_set_from_vertices([tuple(n) for n in tree.normals])
    mesh.materials.append(material)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj
