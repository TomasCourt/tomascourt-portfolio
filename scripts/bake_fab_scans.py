"""Compile Quixel Megaplants USDs & Quixel Megascans 3D models into web-optimized PBR assets.

Run with:
  blender.exe --background --factory-startup --python-exit-code 1 --python scripts/bake_fab_scans.py

Outputs:
  public/media/river-leaves.webp       (1024x1024 RGBA, Cycles-rendered from real USD branchlets)
  public/media/river-silhouettes.webp  (1024x1024 RGBA, Cycles-rendered from assembled Quixel trees)
  public/media/river-scans.webp        (2048x1024 RGBA, 4x2 packed 3D scan + bark diffuse/alpha)
  public/media/river-scans-pbr.webp    (2048x1024 RGB,  4x2 packed OpenGL Normal.XY + Roughness)
  public/media/river-scans.bin         (quantized RSCN v1 binary containing all 22 Three.js meshes)
"""
import json
import math
import random
import struct
import subprocess
import zipfile
from collections import deque
from pathlib import Path

import bpy
import bmesh
from mathutils import Euler, Matrix, Vector
from pxr import Gf, Usd, UsdGeom

ROOT = Path(__file__).resolve().parents[1]
PY311 = r"C:\Python311\python.exe"
ATLAS_SCRIPT = str(ROOT / "scripts/build_pbr_atlases.py")
FAB = ROOT / "media-src/fab"
EX = ROOT / ".cache/fab-extract"
TMP = ROOT / ".cache/bake-tmp"
OUT = ROOT / "public/media"
TMP.mkdir(parents=True, exist_ok=True)
EX.mkdir(parents=True, exist_ok=True)
OUT.mkdir(parents=True, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def ensure_extracted(zip_name: str, sub: str) -> Path:
    dest = EX / sub
    marker = dest / ".done"
    if not marker.exists():
        dest.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(FAB / zip_name) as z:
            z.extractall(dest)
        marker.write_text("1", encoding="utf8")
    return dest


# ---------------------------------------------------------------------------
# 1. Scan UV grid layout matching scripts/build_pbr_atlases.py
# ---------------------------------------------------------------------------
SCAN_SLOTS = {
    "mossy_rock": (0, 1),   # v in [0.0, 0.5], u in [0.00, 0.25]
    "boxwood":    (1, 1),   # v in [0.0, 0.5], u in [0.25, 0.50]
    "river_log":  (2, 1),   # v in [0.0, 0.5], u in [0.50, 0.75]
    "grass":      (3, 1),   # v in [0.0, 0.5], u in [0.75, 1.00]
    "cliff":      (0, 0),   # v in [0.5, 1.0], u in [0.00, 0.25]
    "boulder":    (1, 0),   # v in [0.5, 1.0], u in [0.25, 0.50]
    "bark":       (2, 0),   # v in [0.5, 1.0], u in [0.50, 0.75]
    "granite":    (3, 0),   # v in [0.5, 1.0], u in [0.75, 1.00]
}


def cell_uv_bounds(slot_name: str, pad: float = 0.006):
    col, pil_row = SCAN_SLOTS[slot_name]
    v_row = 1 - pil_row
    return (
        col * 0.25 + pad,
        (col + 1) * 0.25 - pad,
        v_row * 0.5 + pad,
        (v_row + 1) * 0.5 - pad,
    )


# ---------------------------------------------------------------------------
# 2. USD geometry helpers (via pxr.UsdGeom directly in Blender 5.2 Python)
# ---------------------------------------------------------------------------
def usd_mesh_to_blender(usd_mesh: UsdGeom.Mesh, name: str, subset_filter=None, uv_scale: float = 1.0, grid_div: int = 0):
    """Build a Blender Mesh + UVMap from a pxr UsdGeom.Mesh, optionally spatial-clustering dense trunks."""
    pts = usd_mesh.GetPointsAttr().Get()
    counts = usd_mesh.GetFaceVertexCountsAttr().Get()
    fvi = usd_mesh.GetFaceVertexIndicesAttr().Get()

    # Optional uniform spatial voxel clustering for massive Nanite trunks (>30k verts -> ~4k manifold tris in 0.15s)
    if grid_div > 0 and len(pts) > 14000 and subset_filter is None:
        xs = [float(p[0]) for p in pts]; ys = [float(p[1]) for p in pts]; zs = [float(p[2]) for p in pts]
        xmin, ymin, zmin = min(xs), min(ys), min(zs)
        step = max(1e-4, max(max(xs) - xmin, max(ys) - ymin, max(zs) - zmin) / grid_div)
        inv = 1.0 / step
        cell_map = {}
        cell_sums = []
        v2c = [0] * len(pts)
        for vi, p in enumerate(pts):
            k = (int((float(p[0]) - xmin) * inv), int((float(p[1]) - ymin) * inv), int((float(p[2]) - zmin) * inv))
            cid = cell_map.get(k)
            if cid is None:
                cid = len(cell_sums)
                cell_map[k] = cid
                cell_sums.append([0.0, 0.0, 0.0, 0])
            s = cell_sums[cid]
            s[0] += float(p[0]); s[1] += -float(p[2]); s[2] += float(p[1]); s[3] += 1
            v2c[vi] = cid
        c_verts = [(s[0] / s[3], s[1] / s[3], s[2] / s[3]) for s in cell_sums]
        c_faces = []
        seen_tris = set()
        off = 0
        for c in counts:
            poly_c = [v2c[int(fvi[off + k])] for k in range(c)]
            off += c
            # Fan triangulate polygon and skip collapsed cells
            for t in range(1, c - 1):
                tri = (poly_c[0], poly_c[t], poly_c[t + 1])
                if len(set(tri)) == 3:
                    key = tuple(sorted(tri))
                    if key not in seen_tris:
                        seen_tris.add(key)
                        c_faces.append(tri)
        me = bpy.data.meshes.new(name)
        me.from_pydata(c_verts, [], c_faces)
        me.uv_layers.new(name="UVMap")
        me.update()
        return me

    allowed_faces = None
    if subset_filter is not None:
        allowed_faces = set()
        for ss in UsdGeom.Subset.GetAllGeomSubsets(usd_mesh):
            sname = ss.GetPrim().GetName()
            if subset_filter(sname):
                allowed_faces.update(ss.GetIndicesAttr().Get() or [])

    pv = UsdGeom.PrimvarsAPI(usd_mesh).GetPrimvar("st")
    st_vals = pv.Get() if pv else None
    st_idx = pv.GetIndices() if (pv and pv.IsIndexed()) else None
    st_interp = pv.GetInterpolation() if pv else None

    verts = [(float(p[0]), -float(p[2]), float(p[1])) for p in pts]  # USD Y-up -> Blender Z-up
    faces = []
    face_uvs = []
    off = 0
    for fi, c in enumerate(counts):
        poly_vi = [int(fvi[off + k]) for k in range(c)]
        if allowed_faces is None or fi in allowed_faces:
            # Skip degenerate faces with repeated vertices
            if len(set(poly_vi)) >= 3:
                faces.append(poly_vi)
                uvs_p = []
                if st_vals is not None:
                    for k in range(c):
                        li = off + k
                        if st_interp == "faceVarying":
                            idx = int(st_idx[li]) if st_idx is not None else li
                        else:
                            idx = int(st_idx[poly_vi[k]]) if st_idx is not None else poly_vi[k]
                        uv = st_vals[idx] if idx < len(st_vals) else (0.0, 0.0)
                        uvs_p.append((float(uv[0]) * uv_scale, float(uv[1]) * uv_scale))
                else:
                    uvs_p = [(0.0, 0.0)] * c
                face_uvs.append(uvs_p)
        off += c

    # Compact unused vertices so mesh decimation is lightweight
    used = {}
    compact_verts = []
    compact_faces = []
    for f in faces:
        nf = []
        for vi in f:
            nvi = used.get(vi)
            if nvi is None:
                nvi = len(compact_verts)
                used[vi] = nvi
                compact_verts.append(verts[vi])
            nf.append(nvi)
        compact_faces.append(nf)

    me = bpy.data.meshes.new(name)
    me.from_pydata(compact_verts, [], compact_faces)
    uv_layer = me.uv_layers.new(name="UVMap")
    for p_idx, poly in enumerate(me.polygons):
        uvs_p = face_uvs[p_idx]
        for k, li in enumerate(poly.loop_indices):
            uv_layer.data[li].uv = uvs_p[k]
    me.update()
    return me


def find_usd_prim(stage, predicate):
    for p in stage.Traverse():
        if predicate(p):
            return p
    return None


def make_foliage_proto_mat(name: str, rgb_base, rgb_tip, bark_img):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.68
    bsdf.inputs["Specular IOR Level"].default_value = 0.14
    if "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = 0.18
        bsdf.inputs["Subsurface Radius"].default_value = (0.28, 0.65, 0.12)
    uv = nt.nodes.new("ShaderNodeUVMap")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.15
    ramp.color_ramp.elements[0].color = (*rgb_base, 1.0)
    ramp.color_ramp.elements[1].position = 0.92
    ramp.color_ramp.elements[1].color = (*rgb_tip, 1.0)
    nt.links.new(uv.outputs["UV"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["Y"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def make_bark_mat(name: str, bark_img):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.96
    bsdf.inputs["Specular IOR Level"].default_value = 0.06
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bark_img
    tint = nt.nodes.new("ShaderNodeMix")
    tint.data_type = "RGBA"
    tint.blend_type = "MULTIPLY"
    tint.inputs["Factor"].default_value = 1.0
    tint.inputs[7].default_value = (0.42, 0.31, 0.23, 1.0)
    nt.links.new(tex.outputs["Color"], tint.inputs[6])
    nt.links.new(tint.outputs[2], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


# ---------------------------------------------------------------------------
# 3. Render river-leaves.webp from REAL USD 3D foliage prototypes
# ---------------------------------------------------------------------------
def bake_leaves_atlas(bark_path: Path):
    clear_scene()
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 3
    scene.cycles.transparent_max_bounces = 8
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.resolution_x = 512
    scene.render.resolution_y = 512

    if scene.world is None:
        scene.world = bpy.data.worlds.new("World")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (0.62, 0.72, 0.80, 1.0)
    bg.inputs[1].default_value = 1.05

    bpy.ops.object.light_add(type="SUN", location=(6, -10, 12))
    sun = bpy.context.object
    sun.rotation_euler = Vector((0.35, -0.55, 0.65)).to_track_quat("-Z", "Y").to_euler()
    sun.data.energy = 2.55
    sun.data.angle = 0.35

    bark_img = bpy.data.images.load(str(bark_path))
    bark_img.colorspace_settings.name = "sRGB"
    bark_img.use_fake_user = True
    bark_mat = make_bark_mat("TwigBarkMat", bark_img)
    bark_mat.use_fake_user = True

    bpy.ops.object.camera_add(location=(0, -6, 0))
    cam = bpy.context.object
    cam.rotation_euler = Vector((math.pi / 2, 0, 0)).to_euler() if False else Euler((math.pi / 2, 0, 0), "XYZ")
    cam.data.type = "ORTHO"
    cam.data.clip_start = 0.05
    cam.data.clip_end = 50.0
    scene.camera = cam

    # Species quad definitions matching leaf/card quadrant convention:
    # TL=(0,0) Baltic Pine, TR=(512,0) Aleppo Pine, BL=(0,512) Oak/Hornbeam, BR=(512,512) Black Alder
    specs = [
        ("pines", EX / "pine/Tree_Baltic_Pine_01_A.usd", ["Branch01", "Branch02", "Branch03"],
         (0.024, 0.072, 0.018), (0.058, 0.145, 0.030), (0, 0)),
        ("araucaria", EX / "aleppo/Tree_Aleppo_Pine_01_A.usd", ["Twig_Alive1"],
         (0.022, 0.068, 0.018), (0.052, 0.135, 0.028), (512, 0)),
        ("leafy", EX / "hornbeam/Tree_English_Oak_Forest_01_A.usd", ["ASY_Branches_A", "ASY_Branches_B"],
         (0.020, 0.064, 0.016), (0.050, 0.132, 0.026), (0, 512)),
        ("poplar", EX / "alder/Tree_Black_Alder_01_A.usd", ["Twig1_alive", "Twig2_alive"],
         (0.028, 0.084, 0.018), (0.072, 0.175, 0.030), (512, 512)),
    ]

    for key, usd_path, pnames, c_base, c_tip, quad_xy in specs:
        st = Usd.Stage.Open(str(usd_path))
        leaf_mat = make_foliage_proto_mat(f"{key}_leaf", c_base, c_tip, bark_img)
        created = []

        if key == "araucaria":
            # Aleppo Pine nests needle tufts (Branch_1..3) via Twig_Alive1_Instancer onto Twig_Alive1
            twig_p = find_usd_prim(st, lambda p: p.IsA(UsdGeom.Mesh) and p.GetName() == "Twig_Alive1")
            pi_p = find_usd_prim(st, lambda p: p.IsA(UsdGeom.PointInstancer) and p.GetName() == "Twig_Alive1_Instancer")
            if twig_p:
                me_t = usd_mesh_to_blender(UsdGeom.Mesh(twig_p), f"{key}_twig")
                me_t.materials.append(bark_mat)
                ob_t = bpy.data.objects.new(f"{key}_twig", me_t)
                scene.collection.objects.link(ob_t)
                created.append(ob_t)
            if pi_p:
                pi = UsdGeom.PointInstancer(pi_p)
                proto_targets = pi.GetPrototypesRel().GetTargets()
                pidx = pi.GetProtoIndicesAttr().Get()
                xforms = pi.ComputeInstanceTransformsAtTime(Usd.TimeCode.Default(), Usd.TimeCode.Default())
                proto_meshes = {}
                for ti, tpath in enumerate(proto_targets):
                    mp = find_usd_prim(st, lambda p, tp=tpath: p.IsA(UsdGeom.Mesh) and str(p.GetPath()).startswith(str(tp)))
                    if mp:
                        me_l = usd_mesh_to_blender(UsdGeom.Mesh(mp), f"{key}_tuft_{ti}", lambda s: "TwoSided" in s)
                        me_l.materials.append(leaf_mat)
                        proto_meshes[ti] = me_l
                for i in range(len(xforms)):
                    ti = int(pidx[i])
                    if ti not in proto_meshes:
                        continue
                    ob = bpy.data.objects.new(f"{key}_tuft_inst_{i}", proto_meshes[ti])
                    # GfMatrix4d is row-vector transposed relative to mathutils
                    m = xforms[i]
                    pos = Vector((float(m[3][0]), -float(m[3][2]), float(m[3][1])))
                    # Extract Y-up basis and convert to Blender Z-up
                    ax_x = Vector((float(m[0][0]), -float(m[0][2]), float(m[0][1])))
                    ax_y = Vector((float(m[1][0]), -float(m[1][2]), float(m[1][1])))
                    ax_z = Vector((float(m[2][0]), -float(m[2][2]), float(m[2][1])))
                    rot_m = Matrix((
                        (ax_x.x, ax_z.x, ax_y.x, pos.x),
                        (ax_x.y, ax_z.y, ax_y.y, pos.y),
                        (ax_x.z, ax_z.z, ax_y.z, pos.z),
                        (0, 0, 0, 1),
                    ))
                    # Actually Branch_k is itself converted USD Y->Blender Z, so direct axis map:
                    m_bl = Matrix((
                        (float(m[0][0]), float(m[2][0]), float(m[1][0]), pos.x),
                        (-float(m[0][2]), -float(m[2][2]), -float(m[1][2]), pos.y),
                        (float(m[0][1]), float(m[2][1]), float(m[1][1]), pos.z),
                        (0, 0, 0, 1),
                    ))
                    # Flip sign on Y-col (was -z in USD -> Blender Y)
                    m_bl = Matrix((
                        (float(m[0][0]), -float(m[2][0]), float(m[1][0]), pos.x),
                        (-float(m[0][2]), float(m[2][2]), -float(m[1][2]), pos.y),
                        (float(m[0][1]), -float(m[2][1]), float(m[1][1]), pos.z),
                        (0, 0, 0, 1),
                    ))
                    ob.matrix_world = m_bl
                    scene.collection.objects.link(ob)
                    created.append(ob)
        else:
            for pi_i, pname in enumerate(pnames):
                mp = find_usd_prim(st, lambda p, pn=pname: p.IsA(UsdGeom.Mesh) and p.GetName() == pn)
                if not mp:
                    continue
                um = UsdGeom.Mesh(mp)
                me_b = usd_mesh_to_blender(um, f"{key}_b_{pi_i}", lambda s: "Tileable" in s)
                me_l = usd_mesh_to_blender(um, f"{key}_l_{pi_i}", lambda s: "TwoSided" in s)
                me_b.materials.append(bark_mat)
                me_l.materials.append(leaf_mat)
                ob_b = bpy.data.objects.new(f"{key}_b_{pi_i}", me_b)
                ob_l = bpy.data.objects.new(f"{key}_l_{pi_i}", me_l)
                if pi_i > 0:
                    ang = 0.35 if pi_i == 1 else -0.35
                    for ob in (ob_b, ob_l):
                        ob.rotation_euler = Euler((0.0, ang, 0.25), "XYZ")
                scene.collection.objects.link(ob_b)
                scene.collection.objects.link(ob_l)
                created.extend([ob_b, ob_l])

        # Frame orthographic camera on combined bounds (Z-up: height in Z, spread in X)
        bpy.context.view_layer.update()
        min_x, max_x, min_z, max_z = 1e9, -1e9, 1e9, -1e9
        for ob in created:
            for corner in ob.bound_box:
                wc = ob.matrix_world @ Vector(corner)
                min_x = min(min_x, wc.x); max_x = max(max_x, wc.x)
                min_z = min(min_z, wc.z); max_z = max(max_z, wc.z)
        cx = (min_x + max_x) * 0.5
        span_x = max(0.1, max_x - min_x)
        span_z = max(0.1, max_z - min_z)
        ortho = max(span_x, span_z) * 1.02
        cam.data.ortho_scale = ortho
        cam.location = (cx, -6.0, min_z + ortho * 0.46)

        png_out = TMP / f"leaf_{key}.png"
        scene.render.filepath = str(png_out)
        bpy.ops.render.render(write_still=True)
        print(f"[leaves] Rendered {key} from USD ({len(created)} objs, ortho={ortho:.2f})")

        for ob in created:
            bpy.data.objects.remove(ob, do_unlink=True)
        bpy.ops.outliner.orphans_purge(do_recursive=True)

    subprocess.run([PY311, ATLAS_SCRIPT, "--leaves"], check=True)
    return OUT / "river-leaves.webp"


# ---------------------------------------------------------------------------
# 4. Mesh quantization + RSCN v1 binary writer
# ---------------------------------------------------------------------------
def bmesh_islands(bm: bmesh.types.BMesh):
    """Partition BMesh faces into connected components by shared vertices."""
    visited = set()
    islands = []
    for f in bm.faces:
        if f in visited:
            continue
        comp = []
        q = deque([f])
        visited.add(f)
        while q:
            cur = q.popleft()
            comp.append(cur)
            for v in cur.verts:
                for nf in v.link_faces:
                    if nf not in visited:
                        visited.add(nf)
                        q.append(nf)
        islands.append(comp)
    return islands


def extract_mesh_buffers(
    obj: bpy.types.Object,
    uv_bounds: tuple[float, float, float, float],
    wrap_uv: bool = True,
    ao_range: tuple[float, float] = (0.52, 0.96),
    is_foliage_shading: bool = False,
    cylindrical_uv: bool = False,
):
    """Convert Blender Z-up mesh -> Three.js Y-up indexed quantized mesh data."""
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    eval_obj = obj.evaluated_get(deps)
    me = eval_obj.to_mesh()
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    uv_lay = bm.loops.layers.uv.active
    col_lay = bm.loops.layers.color.active

    # Compute local bounds in Three.js Y-up: tx = bx, ty = bz, tz = -by
    pts_t = [Vector((v.co.x, v.co.z, -v.co.y)) for v in bm.verts]
    y_min = min(p.y for p in pts_t) if pts_t else 0.0
    y_max = max(p.y for p in pts_t) if pts_t else 1.0
    c_xz = sum((Vector((p.x, 0.0, p.z)) for p in pts_t), Vector((0, 0, 0))) / max(1, len(pts_t))
    max_r = max((math.hypot(p.x - c_xz.x, p.z - c_xz.z) for p in pts_t), default=1.0)
    max_r = max(1e-4, max_r)
    y_span = max(1e-4, y_max - y_min)

    u0, u1, v0, v1 = uv_bounds
    du, dv = u1 - u0, v1 - v0

    # Per-face island UV shift so tileable seams stay intact when wrapping > [0,1]
    vert_list = []
    vert_map = {}
    indices = []

    me_norms = None
    bm.normal_update()

    for f in bm.faces:
        # Determine tile wrap offset or cylindrical bark UV seam unwrapping per triangle
        uo, vo = 0.0, 0.0
        face_u_vals = []
        if cylindrical_uv:
            for l in f.loops:
                px, py, pz = l.vert.co.x - c_xz.x, l.vert.co.z, -l.vert.co.y - c_xz.z
                face_u_vals.append(((math.atan2(pz, px) / (2.0 * math.pi)) % 1.0, (py * 0.45) % 1.0))
            us_raw = [uv[0] for uv in face_u_vals]
            if max(us_raw) - min(us_raw) > 0.5:
                face_u_vals = [(u + 1.0 if u < 0.5 else u, v) for u, v in face_u_vals]
        elif wrap_uv and uv_lay:
            uc = sum(l[uv_lay].uv.x for l in f.loops) / 3.0
            vc = sum(l[uv_lay].uv.y for l in f.loops) / 3.0
            uo = -math.floor(uc)
            vo = -math.floor(vc)

        tri_idx = []
        for li_f, l in enumerate(f.loops):
            p = Vector((l.vert.co.x, l.vert.co.z, -l.vert.co.y))
            if is_foliage_shading:
                n = Vector((l.vert.normal.x, l.vert.normal.z, -l.vert.normal.y))
                out = Vector((p.x - c_xz.x, (p.y - (y_min + 0.45 * y_span)) * 0.7, p.z - c_xz.z))
                if out.length > 1e-4:
                    n = (n * 0.35 + out.normalized() * 0.65).normalized()
            else:
                n = Vector((l.vert.normal.x, l.vert.normal.z, -l.vert.normal.y)).normalized()

            if cylindrical_uv:
                ux = min(1.0, max(0.0, face_u_vals[li_f][0]))
                vy = min(1.0, max(0.0, face_u_vals[li_f][1]))
            elif uv_lay:
                uv = l[uv_lay].uv
                ux = min(1.0, max(0.0, uv.x + uo if wrap_uv else uv.x))
                vy = min(1.0, max(0.0, uv.y + vo if wrap_uv else uv.y))
            else:
                ux, vy = 0.5, 0.5
            su = u0 + ux * du
            sv = v0 + vy * dv

            if col_lay:
                c = l[col_lay]
                ao_v = (c[0] + c[1] + c[2]) / 3.0
            else:
                hr = (p.y - y_min) / y_span
                rr = math.hypot(p.x - c_xz.x, p.z - c_xz.z) / max_r
                ao_v = ao_range[0] + (ao_range[1] - ao_range[0]) * (0.52 * hr + 0.48 * min(1.0, rr))

            key = (
                round(p.x * 2000), round(p.y * 2000), round(p.z * 2000),
                round(n.x * 60), round(n.y * 60), round(n.z * 60),
                round(su * 2048), round(sv * 2048),
                round(ao_v * 100),
            )
            vi = vert_map.get(key)
            if vi is None:
                vi = len(vert_list)
                vert_map[key] = vi
                vert_list.append((p.x, p.y, p.z, n.x, n.y, n.z, su, sv, ao_v))
            tri_idx.append(vi)
        # USD -> Blender -> Three.js keeps det=+1 right-handed basis; keep original CCW winding!
        indices.extend([tri_idx[0], tri_idx[1], tri_idx[2]])

    bm.free()
    eval_obj.to_mesh_clear()
    return vert_list, indices


def transform_verts_y_up(verts, sx: float, sy: float, sz: float, y_base: float, rot_y: float = 0.0):
    """Normalize geometry to exact Three.js Y-up bounds relative to bottom center."""
    xs = [v[0] for v in verts]
    ys = [v[1] for v in verts]
    zs = [v[2] for v in verts]
    cx = (min(xs) + max(xs)) * 0.5
    cz = (min(zs) + max(zs)) * 0.5
    ymin = min(ys)
    dx = max(1e-4, max(xs) - min(xs))
    dy = max(1e-4, max(ys) - ymin)
    dz = max(1e-4, max(zs) - min(zs))
    kx, ky, kz = sx / dx, sy / dy, sz / dz
    cr, sr = math.cos(rot_y), math.sin(rot_y)
    out = []
    for px, py, pz, nx, ny, nz, u, v, ao in verts:
        rx = (px - cx) * kx
        ry = (py - ymin) * ky + y_base
        rz = (pz - cz) * kz
        x2 = rx * cr - rz * sr
        z2 = rx * sr + rz * cr
        nx2 = nx * cr - nz * sr
        nz2 = nx * sr + nz * cr
        nlen = math.hypot(nx2, ny, nz2) or 1.0
        out.append((x2, ry, z2, nx2 / nlen, ny / nlen, nz2 / nlen, u, v, ao))
    return out


# ---------------------------------------------------------------------------
# 5. Build Quixel USD Trees (Near Trunk + Canopy + Cycles Silhouette)
# ---------------------------------------------------------------------------
TREE_SPECS = [
    ("pines",     EX / "pine/Tree_Baltic_Pine_01_A.usd",            10.2, (0.00, 0.50, 0.50, 1.00), "TL"),
    ("araucaria", EX / "aleppo/Tree_Aleppo_Pine_01_A.usd",          10.8, (0.50, 1.00, 0.50, 1.00), "TR"),
    ("leafy",     EX / "hornbeam/Tree_English_Oak_Forest_01_A.usd",  8.0, (0.00, 0.50, 0.00, 0.50), "BL"),
    ("peumo",     EX / "hornbeam/Tree_English_Oak_Forest_01_B.usd",  7.0, (0.00, 0.50, 0.00, 0.50), None),
    ("poplar",    EX / "alder/Tree_Black_Alder_01_A.usd",           13.0, (0.50, 1.00, 0.00, 0.50), "BR"),
]


def make_canopy_from_instancer(
    stage,
    pi_prim,
    target_h: float,
    raw_h: float,
    raw_cx: float,
    raw_cz: float,
    uv_quad: tuple[float, float, float, float],
    card_count: int,
    card_size: float,
    raw_ymin: float = 0.0,
):
    """Build crossed 3D branchlet cards centered on the exact USD PointInstancer foliage centers."""
    pi = UsdGeom.PointInstancer(pi_prim)
    proto_targets = pi.GetPrototypesRel().GetTargets()
    pidx = pi.GetProtoIndicesAttr().Get()
    xforms = pi.ComputeInstanceTransformsAtTime(Usd.TimeCode.Default(), Usd.TimeCode.Default())

    # Precompute each prototype's actual local center and span in prototype space
    proto_info = {}
    for ti, tp in enumerate(proto_targets):
        pname = tp.name
        if "Dead" in pname or "Decay" in pname:
            proto_info[ti] = None
            continue
        mp = find_usd_prim(stage, lambda p, t=str(tp): p.IsA(UsdGeom.Mesh) and str(p.GetPath()).startswith(t))
        if mp:
            pts = UsdGeom.Mesh(mp).GetPointsAttr().Get()
            if pts:
                xs = [float(v[0]) for v in pts]; ys = [float(v[1]) for v in pts]; zs = [float(v[2]) for v in pts]
                cx, cy, cz = (min(xs)+max(xs))*0.5, (min(ys)+max(ys))*0.5, (min(zs)+max(zs))*0.5
                span = max(0.35, max(max(xs)-min(xs), max(ys)-min(ys), max(zs)-min(zs)))
                proto_info[ti] = (Gf.Vec3d(cx, cy, cz), span)
                continue
        proto_info[ti] = (Gf.Vec3d(0.0, 0.35, 0.0), 0.7)

    sc = target_h / max(1e-4, raw_h)
    anchors = []
    for i, m in enumerate(xforms):
        info = proto_info.get(int(pidx[i]))
        if info is None:
            continue
        p_mid_local, p_span = info
        w_mid = m.Transform(p_mid_local)
        px = (float(w_mid[0]) - raw_cx) * sc
        py = (float(w_mid[1]) - raw_ymin) * sc
        pz = (float(w_mid[2]) - raw_cz) * sc
        if py < target_h * 0.14:
            continue
        dir_y = Vector((float(m[1][0]), float(m[1][1]), float(m[1][2])))
        if dir_y.length < 1e-4:
            dir_y = Vector((px, 0.35 * target_h, pz))
        dir_y.normalize()
        inst_s = max(0.45, min(1.85, Vector((float(m[0][0]), float(m[0][1]), float(m[0][2]))).length))
        anchors.append((px, py, pz, dir_y, inst_s, p_span * sc))

    if not anchors:
        anchors = [(0.0, target_h * 0.7, 0.0, Vector((0, 1, 0)), 1.0, 1.5)]

    # Always keep upper crown peak anchors + evenly stratified body anchors
    anchors.sort(key=lambda a: (round(a[1] * 2.0), math.atan2(a[2], a[0])))
    top_n = min(14, max(4, card_count // 10))
    top_anchors = anchors[-top_n:]
    body = anchors[:-top_n] if len(anchors) > top_n else anchors
    body_need = max(1, card_count - len(top_anchors))
    step = max(1.0, len(body) / body_need)
    picked = [body[min(len(body) - 1, int(i * step))] for i in range(min(body_need, len(body)))] + list(top_anchors)

    u0, u1, v0, v1 = uv_quad
    pad = 0.006
    ua, ub = u0 + pad, u1 - pad
    va, vb = v0 + pad, v1 - pad
    crown_cy = target_h * 0.58
    max_r = max((math.hypot(a[0], a[2]) for a in picked), default=1.0) or 1.0

    verts = []
    indices = []
    rng = random.Random(42)
    for cx, cy, cz, dir_y, inst_s, world_span in picked:
        # Keep branchlet cards full and airy so crowns hold cohesive volume
        w = min(2.35, max(1.18, min(card_size * 0.98, world_span * 0.95))) * (0.85 + 0.24 * inst_s) * rng.uniform(0.90, 1.12)
        h = w * rng.uniform(0.96, 1.16)
        fwd = dir_y
        ref = Vector((0, 1, 0)) if abs(fwd.y) < 0.92 else Vector((1, 0, 0))
        right = fwd.cross(ref).normalized()
        up = right.cross(fwd).normalized()
        radial_n = Vector((cx, (cy - crown_cy) * 0.75, cz))
        if radial_n.length < 1e-4:
            radial_n = Vector((0, 1, 0))
        radial_n.normalize()

        hr = max(0.0, min(1.0, (cy - target_h * 0.15) / (target_h * 0.85)))
        rr = min(1.0, math.hypot(cx, cz) / max_r)
        ao = 0.44 + 0.54 * (0.45 * hr + 0.55 * rr)

        for cross_ang in (0.0, math.pi * 0.48):
            ca, sa = math.cos(cross_ang), math.sin(cross_ang)
            side = (right * ca + up * sa).normalized()
            fn = (right * -sa + up * ca).normalized()
            n_out = (fn * 0.32 + radial_n * 0.68).normalized()
            base = len(verts)
            for sx, sy_t, u_c, v_c in (
                (-0.5, -0.5, ua, va),
                ( 0.5, -0.5, ub, va),
                ( 0.5,  0.5, ub, vb),
                (-0.5,  0.5, ua, vb),
            ):
                vx = cx + side.x * (w * sx) + fwd.x * (h * sy_t)
                vy = cy + side.y * (w * sx) + fwd.y * (h * sy_t)
                vz = cz + side.z * (w * sx) + fwd.z * (h * sy_t)
                verts.append((vx, vy, vz, n_out.x, n_out.y, n_out.z, u_c, v_c, ao))
            indices.extend([base, base + 1, base + 2, base, base + 2, base + 3])
    return verts, indices


def verts_to_blender_obj(name: str, verts, indices, mat):
    """Build Blender Z-up object from Three.js Y-up verts/indices (for Cycles silhouette renders)."""
    bl_verts = [(vx, -vz, vy) for vx, vy, vz, *_ in verts]
    tris = [(indices[i], indices[i + 1], indices[i + 2]) for i in range(0, len(indices), 3)]
    me = bpy.data.meshes.new(name)
    me.from_pydata(bl_verts, [], tris)
    uv_lay = me.uv_layers.new(name="UVMap")
    for poly in me.polygons:
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index
            uv_lay.data[li].uv = (verts[vi][6], verts[vi][7])
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def process_trees(bark_path: Path, leaves_path: Path):
    meshes = {}
    silhouettes_info = {}

    bark_uv = cell_uv_bounds("bark", pad=0.01)

    clear_scene()
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 16
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 2
    scene.cycles.diffuse_bounces = 1
    scene.cycles.glossy_bounces = 0
    scene.cycles.transparent_max_bounces = 128
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.resolution_x = 512
    scene.render.resolution_y = 512

    if scene.world is None:
        scene.world = bpy.data.worlds.new("World")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (0.68, 0.78, 0.86, 1.0)
    bg.inputs[1].default_value = 1.45
    bpy.ops.object.light_add(type="SUN", location=(12, -16, 20))
    sun = bpy.context.object
    sun.rotation_euler = Vector((0.42, 0.35, -0.9)).to_track_quat("-Z", "Y").to_euler()
    sun.data.energy = 3.40
    sun.data.angle = 0.28

    bpy.ops.object.camera_add(location=(0, -35, 5))
    cam = bpy.context.object
    cam.rotation_euler = Euler((math.pi / 2, 0, 0), "XYZ")
    cam.data.type = "ORTHO"
    cam.data.clip_start = 0.1
    cam.data.clip_end = 120.0
    scene.camera = cam

    # Cycles materials using the exact baked bark and leaves textures
    bark_img = bpy.data.images.load(str(bark_path))
    bark_img.colorspace_settings.name = "sRGB"
    bark_img.use_fake_user = True
    leaves_img = bpy.data.images.load(str(leaves_path))
    leaves_img.colorspace_settings.name = "sRGB"
    leaves_img.use_fake_user = True

    mat_bark = make_bark_mat("SilBarkMat", bark_img)
    mat_bark.use_fake_user = True
    mat_leaf = bpy.data.materials.new("SilLeafMat")
    mat_leaf.use_fake_user = True
    mat_leaf.use_nodes = True
    nt = mat_leaf.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.76
    bsdf.inputs["Specular IOR Level"].default_value = 0.08
    translucent = nt.nodes.new("ShaderNodeBsdfTranslucent")
    mix_fol = nt.nodes.new("ShaderNodeMixShader")
    mix_fol.inputs["Fac"].default_value = 0.22
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = leaves_img
    tex.extension = "CLIP"
    hsv = nt.nodes.new("ShaderNodeHueSaturation")
    hsv.inputs["Saturation"].default_value = 1.08
    hsv.inputs["Value"].default_value = 1.95
    transp = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix = nt.nodes.new("ShaderNodeMixShader")
    gt = nt.nodes.new("ShaderNodeMath")
    gt.operation = "GREATER_THAN"
    gt.inputs[1].default_value = 0.28
    nt.links.new(tex.outputs["Color"], hsv.inputs["Color"])
    nt.links.new(hsv.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(hsv.outputs["Color"], translucent.inputs["Color"])
    nt.links.new(bsdf.outputs["BSDF"], mix_fol.inputs[1])
    nt.links.new(translucent.outputs["BSDF"], mix_fol.inputs[2])
    nt.links.new(tex.outputs["Alpha"], gt.inputs[0])
    nt.links.new(gt.outputs["Value"], mix.inputs["Fac"])
    nt.links.new(transp.outputs["BSDF"], mix.inputs[1])
    nt.links.new(mix_fol.outputs["Shader"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])

    for key, usd_path, target_h, leaf_quad, sil_slot in TREE_SPECS:
        st = Usd.Stage.Open(str(usd_path))
        trunk_p = find_usd_prim(
            st,
            lambda p: p.IsA(UsdGeom.Mesh)
            and "Branches" not in str(p.GetPath())
            and "Prototypes" not in str(p.GetPath()),
        )
        pi_p = find_usd_prim(
            st,
            lambda p: p.IsA(UsdGeom.PointInstancer) and "Twig_Alive" not in p.GetName(),
        )

        # Raw USD Y-up trunk measurements for uniform normalization
        pts = UsdGeom.Mesh(trunk_p).GetPointsAttr().Get()
        raw_ymin = min(float(v[1]) for v in pts)
        raw_ymax = max(float(v[1]) for v in pts)
        raw_h = max(1e-4, raw_ymax - raw_ymin)
        raw_cx = (min(float(v[0]) for v in pts) + max(float(v[0]) for v in pts)) * 0.5
        raw_cz = (min(float(v[2]) for v in pts) + max(float(v[2]) for v in pts)) * 0.5
        sc = target_h / raw_h

        me_raw = usd_mesh_to_blender(UsdGeom.Mesh(trunk_p), f"{key}_trunk_raw", grid_div=110)
        bm_fix = bmesh.new()
        bm_fix.from_mesh(me_raw)
        islands = bmesh_islands(bm_fix)
        if len(islands) > 1:
            ground_thresh = raw_ymin + 0.15 * raw_h
            main_isl = max(
                islands,
                key=lambda comp: (
                    1 if min(v.co.z for f in comp for v in f.verts) <= ground_thresh else 0,
                    len(comp),
                ),
            )
            keep_faces = set(main_isl)
            del_faces = [f for f in bm_fix.faces if f not in keep_faces]
            if del_faces:
                bmesh.ops.delete(bm_fix, geom=del_faces, context="FACES")
            orphan_verts = [v for v in bm_fix.verts if not v.link_faces]
            if orphan_verts:
                bmesh.ops.delete(bm_fix, geom=orphan_verts, context="VERTS")
        bmesh.ops.recalc_face_normals(bm_fix, faces=bm_fix.faces[:])
        bm_fix.to_mesh(me_raw)
        bm_fix.free()
        ob_trunk = bpy.data.objects.new(f"{key}_trunk", me_raw)
        ob_trunk.hide_render = True
        scene.collection.objects.link(ob_trunk)

        def scale_trunk_uniform(verts):
            return [
                ((px - raw_cx) * sc, (py - raw_ymin) * sc, (pz - raw_cz) * sc, nx, ny, nz, u, v, ao)
                for px, py, pz, nx, ny, nz, u, v, ao in verts
            ]

        sil_cards = 340 if key in ("araucaria", "poplar") else 270
        can_cards = 155 if key in ("araucaria", "poplar") else 135
        card_sz = 1.88 if key == "araucaria" else (1.82 if key == "poplar" else (1.72 if key == "pines" else 1.78))
        dense_v, dense_i = make_canopy_from_instancer(
            st, pi_p, target_h, raw_h, raw_cx, raw_cz, leaf_quad, card_count=sil_cards, card_size=card_sz, raw_ymin=raw_ymin
        )
        max_canopy_y = max((v[1] for v in dense_v), default=target_h)
        trunk_cap_h = min(target_h, max_canopy_y * 0.98)

        if sil_slot:
            ob_sil_tr = ob_trunk.copy()
            ob_sil_tr.data = ob_trunk.data.copy()
            ob_sil_tr.data.materials.append(mat_bark)
            scene.collection.objects.link(ob_sil_tr)
            if len(ob_sil_tr.data.polygons) > 3500:
                mod = ob_sil_tr.modifiers.new("SilDec", "DECIMATE")
                mod.ratio = 3500.0 / len(ob_sil_tr.data.polygons)
                bpy.context.view_layer.objects.active = ob_sil_tr
                bpy.ops.object.modifier_apply(modifier=mod.name)
            sil_tr_v, sil_tr_i = extract_mesh_buffers(ob_sil_tr, (0.0, 1.0, 0.0, 1.0), ao_range=(0.75, 1.0), cylindrical_uv=True)
            sil_tr_v = scale_trunk_uniform(sil_tr_v)
            sil_tr_v = [(x, min(y, trunk_cap_h), z, nx, ny, nz, u, v, ao) for x, y, z, nx, ny, nz, u, v, ao in sil_tr_v]
            bpy.data.objects.remove(ob_sil_tr, do_unlink=True)
            ob_sil_tr = verts_to_blender_obj(f"{key}_sil_tr", sil_tr_v, sil_tr_i, mat_bark)

            ob_sil_lf = verts_to_blender_obj(f"{key}_sil_lf", dense_v, dense_i, mat_leaf)
            bpy.context.view_layer.update()

            # Measure bounding cylinder in Blender Z-up
            xs, zs = [], []
            for o in (ob_sil_tr, ob_sil_lf):
                for corner in o.bound_box:
                    wc = o.matrix_world @ Vector(corner)
                    xs.append(wc.x); zs.append(wc.z)
            w_span = max(xs) - min(xs)
            h_span = max(zs) - min(zs)
            ortho = max(h_span * 1.06, w_span * 1.08)
            silhouettes_info[key] = round(ortho, 2)
            cam.data.ortho_scale = ortho
            # Align Z=0 with -0.025*ortho..0.975*ortho (matching crossedTreeGeometry!)
            cam.location = ((min(xs) + max(xs)) * 0.5, -35.0, ortho * 0.475)
            png_out = TMP / f"sil_{key}.png"
            scene.render.filepath = str(png_out)
            bpy.ops.render.render(write_still=True)
            print(f"[sil] Rendered {key} Quixel tree -> ortho={ortho:.2f}")
            bpy.data.objects.remove(ob_sil_tr, do_unlink=True)
            bpy.data.objects.remove(ob_sil_lf, do_unlink=True)

        # Decimate trunk tightly (<= 560 tris) across 2 passes if needed
        for pass_i in range(2):
            poly_n = len(ob_trunk.data.polygons)
            if poly_n <= 560:
                break
            mod = ob_trunk.modifiers.new(f"WebDec{pass_i}", "DECIMATE")
            mod.ratio = 460.0 / poly_n
            bpy.context.view_layer.objects.active = ob_trunk
            bpy.ops.object.modifier_apply(modifier=mod.name)

        tr_v, tr_i = extract_mesh_buffers(ob_trunk, bark_uv, ao_range=(0.48, 0.92), cylindrical_uv=True)
        tr_v = scale_trunk_uniform(tr_v)
        tr_v = [(x, min(y, trunk_cap_h), z, nx, ny, nz, u, v, ao) for x, y, z, nx, ny, nz, u, v, ao in tr_v]
        bpy.data.objects.remove(ob_trunk, do_unlink=True)
        bpy.ops.outliner.orphans_purge(do_recursive=True)

        can_v, can_i = make_canopy_from_instancer(
            st, pi_p, target_h, raw_h, raw_cx, raw_cz, leaf_quad, card_count=can_cards, card_size=card_sz * 1.06, raw_ymin=raw_ymin
        )
        meshes[f"{key}_trunk"] = (tr_v, tr_i, 0)
        meshes[f"{key}_canopy"] = (can_v, can_i, 1)
        print(f"[tree] {key}: trunk={len(tr_i)//3} tris, canopy={len(can_i)//3} tris")

    subprocess.run([PY311, ATLAS_SCRIPT, "--silhouettes"], check=True)
    return meshes, silhouettes_info


# ---------------------------------------------------------------------------
# 6. Import & process 3D Megascans Props (rocks, shrub, log, grass, rush, cliff, boulder)
# ---------------------------------------------------------------------------
def keep_selected_islands(obj: bpy.types.Object, target_tris: int, scale_islands: float = 1.0):
    """For non-manifold alpha-card foliage (Boxwood/Grass), subsample whole connected leaf/blade islands."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    islands = bmesh_islands(bm)
    if not islands:
        bm.free()
        return
    # Sort deterministically from outside-in / top-down, then take strided islands to hit ~target_tris
    avg_tris = max(1.0, len(bm.faces) / len(islands))
    keep_n = max(6, min(len(islands), int(round(target_tris / avg_tris))))
    step = len(islands) / keep_n
    keep_faces = set()
    keep_verts = set()
    rng = random.Random(101)
    # Shuffle deterministically so kept leaves distribute uniformly throughout bush/clump volume
    idx_order = list(range(len(islands)))
    rng.shuffle(idx_order)
    for k in idx_order[:keep_n]:
        comp = islands[k]
        # Scale vertices slightly around island centroid so foliage stays full at lower card count
        if scale_islands != 1.0:
            vs = {v for f in comp for v in f.verts}
            ctr = sum((v.co for v in vs), Vector((0, 0, 0))) / len(vs)
            for v in vs:
                v.co = ctr + (v.co - ctr) * scale_islands
        for f in comp:
            keep_faces.add(f)
            for v in f.verts:
                keep_verts.add(v)
    del_faces = [f for f in bm.faces if f not in keep_faces]
    if del_faces:
        bmesh.ops.delete(bm, geom=del_faces, context="FACES")
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def process_props(meshes: dict):
    clear_scene()
    box_dir = ensure_extracted("boxwood_low.zip", "boxwood")
    grs_dir = ensure_extracted("grass_clumps_low.zip", "grass")
    log_dir = ensure_extracted("river_log_low.zip", "log")

    def import_one(path: Path, node_substr: str | None = None) -> bpy.types.Object:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(path))
        new_objs = [o for o in bpy.data.objects if o not in before and o.type == "MESH"]
        chosen = None
        if node_substr:
            chosen = next((o for o in new_objs if node_substr in o.name), None)
        if not chosen:
            chosen = new_objs[0]
        for o in new_objs:
            if o != chosen:
                bpy.data.objects.remove(o, do_unlink=True)
        chosen.parent = None
        bpy.context.view_layer.objects.active = chosen
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        return chosen

    # Helper to decimate watertight scan and store exact Three.js Y-up geometry
    def bake_watertight(src_path: Path, out_specs: list[tuple[str, int, str, tuple, float]]):
        # out_specs: (key, tris, slot_name, (sx, sy, sz, y_base), rot_y)
        base_obj = import_one(src_path)
        for key, tris, slot_name, (sx, sy, sz, y_base), rot_y in out_specs:
            ob = base_obj.copy()
            ob.data = base_obj.data.copy()
            bpy.context.scene.collection.objects.link(ob)
            if len(ob.data.polygons) > tris:
                mod = ob.modifiers.new("Dec", "DECIMATE")
                mod.ratio = tris / len(ob.data.polygons)
                bpy.context.view_layer.objects.active = ob
                bpy.ops.object.modifier_apply(modifier=mod.name)
            v, i = extract_mesh_buffers(ob, cell_uv_bounds(slot_name, pad=0.008), wrap_uv=True, ao_range=(0.52, 0.96))
            v = transform_verts_y_up(v, sx=sx, sy=sy, sz=sz, y_base=y_base, rot_y=rot_y)
            meshes[key] = (v, i, 0)
            bpy.data.objects.remove(ob, do_unlink=True)
            print(f"[prop] {key}: {len(i)//3} tris")
        bpy.data.objects.remove(base_obj, do_unlink=True)
        bpy.ops.outliner.orphans_purge(do_recursive=True)

    # 1. Rocks (mossy cluster: wasmScatter subtracts 0.46*size, so Y: -0.25..1.35 settles snugly!)
    bake_watertight(FAB / "mossy_cluster_low.glb", [
        ("rocks_near", 560, "mossy_rock", (2.55, 1.55, 1.95, -0.22), 0.14),
        ("rocks_far",  150, "mossy_rock", (2.55, 1.55, 1.95, -0.22), 0.14),
    ])

    # 2. River log (wasmScatter subtracts 0.65*size -> Y: +0.52..1.18 sits flush on riverbank!)
    bake_watertight(log_dir / "tjrtcibda_tier_3.gltf", [
        ("log_near", 360, "river_log", (3.65, 0.72, 0.90, 0.52), 0.0),
        ("log_far",  105, "river_log", (3.65, 0.72, 0.90, 0.52), 0.0),
    ])

    # 3. Hero coastal cliff & village quay boulder (placed directly at ground by landmarks.ts)
    # Use broad layered granite rock for cliff_hero so coastal headlands have natural ledges with zero spikes
    bake_watertight(FAB / "granite_rock_low.glb", [
        ("cliff_hero", 854, "granite", (2.85, 1.35, 2.25, -0.55), 0.25),
    ])
    bake_watertight(FAB / "beach_boulder_low.glb", [
        ("quay_boulder", 420, "boulder", (2.25, 1.25, 1.85, -0.35), 0.0),
    ])

    # 4. Shrub (Boxwood VarB_LOD2: 3222 tris -> island subsample near=520, far=160; Y: +0.48..2.22)
    box_obj = import_one(box_dir / "standard/wfypfa3ha_tier_3_nonUE.gltf", "SM_wfypfa3ha_VarB_LOD2")
    for key, tris, sc_isl in [("shrub_near", 520, 1.24), ("shrub_far", 160, 1.48)]:
        ob = box_obj.copy()
        ob.data = box_obj.data.copy()
        bpy.context.scene.collection.objects.link(ob)
        keep_selected_islands(ob, tris, scale_islands=sc_isl)
        v, i = extract_mesh_buffers(
            ob, cell_uv_bounds("boxwood", pad=0.008), wrap_uv=False, ao_range=(0.46, 0.96), is_foliage_shading=True
        )
        v = transform_verts_y_up(v, sx=2.15, sy=1.74, sz=2.15, y_base=0.48)
        meshes[key] = (v, i, 0)
        bpy.data.objects.remove(ob, do_unlink=True)
        print(f"[prop] {key}: {len(i)//3} tris")
    bpy.data.objects.remove(box_obj, do_unlink=True)

    # 5. Grass & Rush (Grass Clumps VarB_LOD1 & VarC_LOD1; Y: +0.50..1.46 / +0.50..2.12)
    for key_prefix, node_name, near_t, far_t, dims in [
        ("grass", "SM_rbdoo_VarB_LOD1", 238, 96, (1.28, 0.96, 1.22, 0.50)),
        ("rush",  "SM_rbdoo_VarC_LOD1", 274, 110, (1.12, 1.62, 1.08, 0.50)),
    ]:
        gr_obj = import_one(grs_dir / "standard/rbdoo_tier_3_nonUE.gltf", node_name)
        for suffix, tris, sc_isl in [("near", near_t, 1.05), ("far", far_t, 1.22)]:
            key = f"{key_prefix}_{suffix}"
            ob = gr_obj.copy()
            ob.data = gr_obj.data.copy()
            bpy.context.scene.collection.objects.link(ob)
            if len(ob.data.polygons) > tris:
                keep_selected_islands(ob, tris, scale_islands=sc_isl)
            v, i = extract_mesh_buffers(
                ob, cell_uv_bounds("grass", pad=0.008), wrap_uv=False, ao_range=(0.54, 0.98), is_foliage_shading=True
            )
            v = transform_verts_y_up(v, sx=dims[0], sy=dims[1], sz=dims[2], y_base=dims[3])
            meshes[key] = (v, i, 0)
            bpy.data.objects.remove(ob, do_unlink=True)
            print(f"[prop] {key}: {len(i)//3} tris")
        bpy.data.objects.remove(gr_obj, do_unlink=True)


# ---------------------------------------------------------------------------
# 7. Serialize RSCN v1 binary pack
# ---------------------------------------------------------------------------
def write_rscn(meshes: dict, path: Path):
    chunks = bytearray()
    header = bytearray()
    header += struct.pack("<4sHH", b"RSCN", 1, len(meshes))

    for name, (verts, indices, flags) in meshes.items():
        assert len(verts) <= 65535, f"{name} exceeds uint16 vertices: {len(verts)}"
        xs = [v[0] for v in verts]; ys = [v[1] for v in verts]; zs = [v[2] for v in verts]
        bmin = (min(xs), min(ys), min(zs))
        bsiz = (max(1e-4, max(xs) - bmin[0]), max(1e-4, max(ys) - bmin[1]), max(1e-4, max(zs) - bmin[2]))

        name_b = name.encode("utf8")
        # Align geometry data chunk to 4 bytes
        while len(chunks) % 4 != 0:
            chunks.append(0)
        data_off = len(chunks)

        header += struct.pack("<B", len(name_b)) + name_b
        header += struct.pack("<6fIIII", *bmin, *bsiz, len(verts), len(indices), flags, data_off)

        for x, y, z, nx, ny, nz, u, v, ao in verts:
            qx = min(65535, max(0, int(round((x - bmin[0]) / bsiz[0] * 65535.0))))
            qy = min(65535, max(0, int(round((y - bmin[1]) / bsiz[1] * 65535.0))))
            qz = min(65535, max(0, int(round((z - bmin[2]) / bsiz[2] * 65535.0))))
            chunks += struct.pack("<3H", qx, qy, qz)
        for x, y, z, nx, ny, nz, u, v, ao in verts:
            ix = min(127, max(-127, int(round(nx * 127.0))))
            iy = min(127, max(-127, int(round(ny * 127.0))))
            iz = min(127, max(-127, int(round(nz * 127.0))))
            chunks += struct.pack("<3b", ix, iy, iz)
        for x, y, z, nx, ny, nz, u, v, ao in verts:
            qu = min(65535, max(0, int(round(min(1.0, max(0.0, u)) * 65535.0))))
            qv = min(65535, max(0, int(round(min(1.0, max(0.0, v)) * 65535.0))))
            chunks += struct.pack("<2H", qu, qv)
        for x, y, z, nx, ny, nz, u, v, ao in verts:
            qa = min(255, max(0, int(round(min(1.0, max(0.42, ao)) * 255.0))))
            chunks += struct.pack("<B", qa)
        # Pad indices to 2-byte alignment
        if len(chunks) % 2 != 0:
            chunks.append(0)
        for idx in indices:
            chunks += struct.pack("<H", idx)

    total = bytes(header) + bytes(chunks)
    path.write_bytes(total)
    print(f"[bin] Wrote {path.name}: {len(total)} bytes ({len(total)/1024:.1f} KB), {len(meshes)} meshes")


def main():
    import sys
    regen = "--regen" in sys.argv
    bark_path = TMP / "bark_diffuse.png"
    if regen or not (OUT / "river-scans.webp").exists() or not bark_path.exists():
        subprocess.run([PY311, ATLAS_SCRIPT, "--scans"], check=True)
    leaves_path = OUT / "river-leaves.webp"
    if regen or not leaves_path.exists():
        leaves_path = bake_leaves_atlas(bark_path)
    meshes, orthos = process_trees(bark_path, leaves_path)
    process_props(meshes)
    write_rscn(meshes, OUT / "river-scans.bin")
    print("SILHOUETTE_ORTHOS=" + json.dumps(orthos))


if __name__ == "__main__":
    main()
