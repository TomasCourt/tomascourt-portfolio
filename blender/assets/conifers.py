"""Conifers of the river, modelled by rule: araucaria and pine, two of each, three levels.

    blender --background --python blender/assets/conifers.py -- [sheet.png]

Writes public/media/river-conifers.bin and, if asked, renders a contact sheet. The seeds are fixed,
so two runs give the same file. The foliage is solid geometry: no transparent leaves, which cost
a GPU every layer they cover, and every level comes from the same rule with fewer, larger blades.
"""

import math
import random
import struct
import sys
from pathlib import Path

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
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


def araucaria(seed, level):
    """Bare trunk and a parasol: whorls that bend down, turn up at the end and carry the leaves there."""
    r = random.Random(seed)
    H = 12.6 * r.uniform(0.96, 1.05)
    spread = 4.9 * r.uniform(0.93, 1.08)
    low = 0.62 + r.uniform(-0.03, 0.03)
    tree = Tree(seed * 31 + 7, H, H * 0.78, (spread, spread, H * 0.25))
    sides, wood = ((8, 6), (6, 4), (4, 2))[level]
    lean = r.uniform(-0.35, 0.35)
    tree.trunk(H * 0.97, np.linspace(0.40, 0.07, wood) * (1 + 0.45 * (np.arange(wood) == 0)), sides, (0.055, 0.045, 0.040), (0.150, 0.125, 0.108), lean)
    dark, light = (0.020, 0.052, 0.028), (0.126, 0.204, 0.066)
    whorls, arms, tufts, sprigs, size = ((6, 9, 3, 7, 1.0), (5, 7, 2, 4, 1.45), (3, 6, 1, 3, 2.35))[level]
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
    crown = (5, 3, 2)[level]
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
    sides, wood = ((7, 5), (5, 3), (3, 2))[level]
    lean = r.uniform(-0.2, 0.2)
    tree.trunk(H * 0.96, np.linspace(0.27, 0.03, wood) * (1 + 0.40 * (np.arange(wood) == 0)), sides, (0.034, 0.026, 0.020), (0.074, 0.054, 0.040), lean)
    dark, light = (0.018, 0.046, 0.026), (0.104, 0.182, 0.064)
    whorls, arms, sprigs, size = ((18, 10, 6, 1.0), (11, 7, 4, 1.45), (7, 5, 2, 2.2))[level]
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
    tip = (4, 3, 2)[level]
    for k in range(tip):
        a = math.tau * k / tip
        tree.blade(np.array((lean, 0, H * 0.90)), np.array((math.cos(a) * 0.30, math.sin(a) * 0.30, 1.0)), 1.15, 0.36 * size**0.5, dark, light)
    return tree


SPECIES = {"araucaria": (araucaria, (4, 23)), "pines": (pine, (5, 12))}
BUDGET = (2700, 800, 160)


def build():
    trees = {}
    for name, (rule, seeds) in SPECIES.items():
        for letter, seed in zip("ab", seeds):
            for level in range(3):
                tree = rule(seed, level)
                key = f"{name}_{letter}{level}"
                assert len(tree.faces) <= BUDGET[level], f"{key}: {len(tree.faces)} triangles"
                assert len(tree.verts) < 65536
                trees[key] = tree
    return trees


def write(trees, path):
    """RTRE: name, bounds, counts; then positions (u16), normals (i8), colour and sway (u8), indices (u16)."""
    head, body = [b"RTRE", struct.pack("<HH", 1, len(trees))], []
    offset = 0
    for name, t in trees.items():
        # Blender's z is up and three's is y.
        turn = lambda v: np.asarray(v)[:, (0, 2, 1)] * (1, 1, -1)
        pos, normal = turn(t.verts), turn(t.normals)
        low, size = pos.min(0), np.ptp(pos, axis=0)
        color = np.sqrt(np.asarray(t.colors))  # finer steps in the dark tones
        blocks = [
            np.round((pos - low) / size * 65535).astype("<u2"),
            np.round(np.c_[normal, np.zeros(len(pos))] * 127).astype("i1"),
            np.round(np.c_[color, t.sway] * 255).astype("u1"),
            np.asarray(t.faces, "<u2"),
        ]
        data = b""
        for block in blocks:
            data += block.tobytes()
            data += b"\0" * (-len(data) % 4)
        key = name.encode()
        head.append(struct.pack("<B", len(key)) + key + struct.pack("<6f3I", *low, *size, len(pos), len(t.faces) * 3, offset))
        body.append(data)
        offset += len(data)
    path.write_bytes(b"".join(head + body))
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


def sheet(trees, path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene

    def paint(name, vertex_colors, color=(0.1, 0.1, 0.1, 1)):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nodes = m.node_tree.nodes
        shader = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
        shader.inputs["Roughness"].default_value = 0.95
        shader.inputs["Base Color"].default_value = color
        if vertex_colors:
            col = nodes.new("ShaderNodeVertexColor")
            col.layer_name = "Col"
            m.node_tree.links.new(col.outputs["Color"], shader.inputs["Base Color"])
        return m

    foliage = paint("tree", True)
    x = 0
    for name in ("araucaria", "pines"):
        for letter in "ab":
            step = 9.6 if name == "araucaria" else 7.2
            mesh_object(f"{name}_{letter}", trees[f"{name}_{letter}0"], foliage).location = (x + step / 2, 0, 0)
            x += step
    width = x
    # The other two levels at the size they have on screen when they take over.
    for level, scale, y in ((1, 0.42, 0), (2, 0.20, 0)):
        x += 1.2
        for name in ("araucaria", "pines"):
            step = (9.0 if name == "araucaria" else 6.6) * scale
            obj = mesh_object(f"{name}_{level}", trees[f"{name}_a{level}"], foliage)
            obj.location, obj.scale = (x + step / 2, y, 0), (scale,) * 3
            x += step
    bpy.ops.mesh.primitive_plane_add(size=400, location=(x / 2, 0, 0))
    bpy.context.object.data.materials.append(paint("ground", False, (0.115, 0.125, 0.062, 1)))
    world = bpy.data.worlds.new("sky")
    scene.world = world
    world.use_nodes = True
    back = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    back.inputs[0].default_value, back.inputs[1].default_value = (0.62, 0.68, 0.80, 1), 0.85
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.data.color, sun.data.angle = 3.6, (1.0, 0.84, 0.64), 0.03
    sun.rotation_euler = (math.radians(58), 0, math.radians(38))
    scene.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.lens = 70
    cam.data.shift_y = 0.085
    w, h = 1800, 820
    distance = (x + 1.5) / 2 / math.tan(cam.data.angle / 2)
    cam.location = (x / 2, -distance, 5.4)
    cam.rotation_euler = (math.radians(89.2), 0, 0)
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 32
    scene.cycles.use_denoising = False
    scene.render.resolution_x, scene.render.resolution_y = w, h
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = 0.55
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    forest = build()
    for name, t in forest.items():
        print(name, len(t.faces), "triangles", len(t.verts), "vertices")
    print("river-conifers.bin", write(forest, ROOT / "public/media/river-conifers.bin"), "bytes")
    if args:
        sheet(forest, Path(args[0]).resolve())
