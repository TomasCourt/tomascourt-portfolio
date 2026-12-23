"""Everything planted along the river, modelled by rule.

    blender --background --python blender/assets/nature.py -- [sheet.png]

Writes river-nature.bin and river-headland.bin in public/media and, if asked, renders a contact sheet. The seeds are fixed, so
two runs give the same file. Leaves are solid geometry: transparent ones cost a GPU every layer they
cover. Each level comes from the same rule with fewer, larger pieces.
"""

import math
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import plants
import stones
from kit import mesh_object, write

ROOT = Path(__file__).resolve().parents[2]

# name: rule, one seed per variant, most triangles at each level
CAST = {
    "araucaria": (plants.araucaria, (4, 23), (2400, 640, 110, 40)),
    "pines": (plants.pine, (5, 12), (1800, 520, 130, 40)),
    "poplar": (plants.poplar, (3, 8), (1800, 500, 110, 32)),
    "peumo": (plants.peumo, (2, 9), (1800, 500, 110, 32)),
    "leafy": (plants.quillay, (6, 14), (1900, 560, 110, 32)),
    "shrub": (plants.scrub, (1, 5), (260, 60, 20)),
    "chagual": (plants.chagual, (2,), (210, 60, 14)),
    "grass": (plants.coiron, (1,), (54, 18, 6)),
    "rush": (plants.rush, (3,), (54, 18, 6)),
    "rocks": (stones.rock, (31, 47, 58), (500, 145, 40)),
    "quay": (stones.quay, (22,), (430, 135, 40)),
    "cliff": (stones.crag, (17, 41), (840, 300, 90)),
    "log": (stones.log, (7,), (140, 60, 24)),
    "headland": (stones.headland, (5,), (9000, 2500)),
}


def build():
    made = {}
    for name, (rule, seeds, budget) in CAST.items():
        for letter, seed in zip("abc", seeds):
            for level in range(len(budget)):
                key, shape = f"{name}_{letter}{level}", rule(seed, level)
                assert 0 < len(shape.faces) <= budget[level], f"{key}: {len(shape.faces)} triangles, over {budget[level]}"
                assert len(shape.verts) < 65536
                made[key] = shape
    return made


def sheet(shapes, path):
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

    skin = paint("nature", True)
    rows = (
        (0.0, 1.0, 0, [(n, s) for n, s in (("araucaria", 9.4), ("pines", 6.2), ("poplar", 3.9), ("peumo", 7.6), ("leafy", 8.0))]),
        (-13.0, 1.0, 1, [(n, s) for n, s in (("araucaria", 9.4), ("pines", 6.2), ("poplar", 3.9), ("peumo", 7.6), ("leafy", 8.0))]),
        (-24.0, 2.35, 0, [(n, s) for n, s in (("rocks", 3.0), ("quay", 2.6), ("cliff", 3.3), ("log", 4.0), ("shrub", 2.4), ("chagual", 2.6), ("grass", 1.5), ("rush", 1.5))]),
    )
    width = 0
    for y, scale, level, names in rows:
        x = 0
        for name, step in names:
            for letter in "abc"[: len(CAST[name][1])]:
                obj = mesh_object(f"{name}_{letter}{level}", shapes[f"{name}_{letter}{level}"], skin)
                obj.location, obj.scale = (x + step * scale / 2, y, -0.45 * scale if scale > 1 else 0), (scale,) * 3
                x += step * scale
        width = max(width, x)
    bpy.ops.mesh.primitive_plane_add(size=600, location=(width / 2, 0, 0))
    bpy.context.object.data.materials.append(paint("ground", False, (0.115, 0.125, 0.062, 1)))
    world = bpy.data.worlds.new("sky")
    scene.world = world
    world.use_nodes = True
    back = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    back.inputs[0].default_value, back.inputs[1].default_value = (0.62, 0.68, 0.80, 1), 0.95
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.data.color, sun.data.angle = 3.8, (1.0, 0.86, 0.68), 0.03
    sun.rotation_euler = (math.radians(52), 0, math.radians(38))
    scene.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = width * 1.02
    tilt = math.radians(62)
    cam.rotation_euler = (tilt, 0, 0)
    aim = (width / 2, -8.5, 3.0)
    cam.location = (aim[0], aim[1] - math.sin(tilt) * 200, aim[2] + math.cos(tilt) * 200)
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = False
    scene.render.resolution_x, scene.render.resolution_y = 1900, 1060
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = 0.5
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    nature = build()
    for name, shape in nature.items():
        print(f"{name:14}{len(shape.faces):6} triangles{len(shape.verts):7} vertices")
    # The lighthouse stands at the end of the river: its rock can arrive once the trip has begun.
    late = {name: shape for name, shape in nature.items() if name.startswith("headland")}
    first = {name: shape for name, shape in nature.items() if name not in late}
    for name, part in (("river-nature.bin", first), ("river-headland.bin", late)):
        print(name, write(part, ROOT / "public/media" / name), "bytes")
    if args:
        sheet(nature, Path(args[0]).resolve())
