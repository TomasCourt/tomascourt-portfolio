"""Run with Blender --background --factory-startup --python-exit-code 1 --python scripts/render_silhouettes.py.
Renders 4 high-detail Blender + foliage-card tree quadrants with transparent background
so distant crossed-plane impostors match close-up 3D trees 1:1 in silhouette and color.
"""
import math
import sys
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector

root = Path(__file__).resolve().parents[1]
out_dir = Path(sys.argv[sys.argv.index("--") + 1]) if "--" in sys.argv else root / ".sil-tmp"
out_dir.mkdir(parents=True, exist_ok=True)

# Execute forest.py helpers by loading its module namespace (it generates treePack.ts too, which is already tracked).
# Wait: avoid mutating treePack.ts unnecessarily by running its functions cleanly on an isolated temp copy,
# or simply importing math/geometry logic. Let's read forest.py functions safely without touching treePack.ts!
forest_src = (root / "scripts/forest.py").read_text(encoding="utf8")
prefix_src = forest_src.split("anchors={}", 1)[0]
ns = {"__file__": str(root / "scripts/forest.py")}
exec(compile(prefix_src, "forest_defs.py", "exec"), ns)

anchors = {}
ns["anchors"] = anchors
build = ns["build"]
sprays_data = anchors

scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 16
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 2
scene.cycles.diffuse_bounces = 1
scene.cycles.glossy_bounces = 0
scene.cycles.transparent_max_bounces = 8
scene.render.film_transparent = True
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.render.resolution_x = 512
scene.render.resolution_y = 512
scene.render.resolution_percentage = 100

# Bright, flat-balanced daylight world + sun matching river valley illumination
scene.world.use_nodes = True
bg = scene.world.node_tree.nodes["Background"]
bg.inputs[0].default_value = (0.72, 0.80, 0.90, 1.0)
bg.inputs[1].default_value = 1.05

bpy.ops.object.light_add(type="SUN", location=(10, -14, 18))
sun = bpy.context.object
sun.rotation_euler = Vector((0.42, 0.35, -0.9)).to_track_quat("-Z", "Y").to_euler()
sun.data.energy = 2.6
sun.data.angle = 0.28

leaves_img = bpy.data.images.load(str(root / "public/media/river-leaves.webp"))
leaves_img.colorspace_settings.name = "sRGB"

def make_leaf_material():
    mat = bpy.data.materials.new("LeafCardMat")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.9
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = leaves_img
    tex.extension = "CLIP"
    # Alpha-clipped shader: Transparent BSDF mixed by alpha > 0.42
    transp = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix = nt.nodes.new("ShaderNodeMixShader")
    gt = nt.nodes.new("ShaderNodeMath")
    gt.operation = "GREATER_THAN"
    gt.inputs[1].default_value = 0.40
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex.outputs["Alpha"], gt.inputs[0])
    nt.links.new(gt.outputs["Value"], mix.inputs["Fac"])
    nt.links.new(transp.outputs["BSDF"], mix.inputs[1])
    nt.links.new(bsdf.outputs["BSDF"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])
    return mat

leaf_mat = make_leaf_material()

def add_leaf_fans_obj(key: str, cluster: list):
    pine = key in ("pines", "araucaria")
    u0 = 0.0 if (pine or key == "poplar") else 0.5
    v0 = 0.5 if (pine or key == "leafy") else 0.0
    verts, uvs, faces = [], [], []
    for i, item in enumerate(cluster):
        tx, ty, tz, angle, w, d, h = item
        if not pine and w > 0.85:
            continue
        # Convert Three.js sprig coords back to Blender Z-up: (tx, -tz, ty)
        bx, by, bz = tx, -tz, ty
        a = angle + math.sin(i * 17.27) * 0.75
        width = max(w * 0.85, d * 1.36)
        height = max(0.43, h * 1.78)
        lean = w * 1.42 if key == "pines" else w * 0.82
        start = len(verts)
        for side, t in ((-1, 0), (1, 0), (1, 1), (-1, 1)):
            radial = (t - 0.14) * lean
            px = bx + radial * math.cos(a) + side * width * math.sin(a)
            pz = bz + (t - 0.38) * height + (-0.37 * radial if key == "pines" else 0.0)
            py = by + radial * math.sin(a) - side * width * math.cos(a)
            verts.append((px, py, pz))
            uvs.append((u0 + 0.25 + side * 0.244, v0 + 0.006 + t * 0.488))
        faces.append((start, start + 1, start + 2, start + 3))
    mesh = bpy.data.meshes.new(f"{key}_fans")
    mesh.from_pydata(verts, [], faces)
    uv_layer = mesh.uv_layers.new(name="UVMap")
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            vi = mesh.loops[li].vertex_index
            uv_layer.data[li].uv = uvs[vi]
    mesh.materials.append(leaf_mat)
    obj = bpy.data.objects.new(f"{key}_fans", mesh)
    scene.collection.objects.link(obj)
    return obj

# Species to render for the 2x2 silhouette atlas (top-left, top-right, bottom-left, bottom-right)
SPECIES = [
    ("pines", "Pino", 10.6, 6.2),
    ("araucaria", "Araucaria", 11.2, 7.6),
    ("leafy", "Quillay", 8.0, 6.8),
    ("poplar", "Álamo", 13.0, 4.4),
]

bpy.ops.object.camera_add(location=(0, -30, 5))
cam = bpy.context.object
cam.rotation_euler = Vector((math.pi / 2, 0, 0))
cam.data.type = "ORTHO"
cam.data.clip_start = 0.1
cam.data.clip_end = 100.0
scene.camera = cam

# Build all 4 trees cleanly
built_objs = {}
for key, label, _, _ in SPECIES:
    build(key, True)
    # Find created object
    obj = bpy.data.objects.get(label)
    obj.location = (0, 0, 0)
    obj.hide_render = True
    fans = add_leaf_fans_obj(key, sprays_data[key])
    fans.location = (0, 0, 0)
    fans.hide_render = True
    built_objs[key] = (obj, fans)

for key, _, h_span, w_span in SPECIES:
    for k, (o, f) in built_objs.items():
        hide = k != key
        o.hide_render = hide
        f.hide_render = hide
    ortho = max(h_span * 1.05, w_span * 1.08)
    cam.data.ortho_scale = ortho
    # Anchor z=0 near bottom (2% up from bottom edge -> center at z = ortho * 0.48)
    cam.location = (0, -30, ortho * 0.475)
    scene.render.filepath = str(out_dir / f"{key}.png")
    bpy.ops.render.render(write_still=True)
    print(f"Rendered {key} ortho={ortho:.2f} -> {scene.render.filepath}")
