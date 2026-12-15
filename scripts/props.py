"""Run with Blender --background --factory-startup --python-exit-code 1 --python scripts/props.py.
Build stylized Chilean vernacular houses, self-contained experience stations,
large readable project lantern sculptures, cinema props, coastal keeper cottage & fauna.
Blender Z-up -> Three.js Y-up: (bx, by, bz) -> (bx, bz, -by).
Therefore Blender +Y maps to Three.js -Z (the river-facing front).
"""
import base64
import json
import math
import struct
from pathlib import Path
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

root = Path(__file__).resolve().parents[1]
if not bpy.app.background or bpy.data.filepath:
    raise RuntimeError("Run in a fresh background instance")

tau = math.tau

verts: list[tuple[float, float, float]] = []
colors: list[tuple[float, float, float]] = []
faces: list[tuple[int, ...]] = []
current_windows: list[list[float]] = []


def tint(hex_code: str, shade: float = 1.0) -> tuple[float, float, float]:
    return tuple(min(1.0, ((v / 255.0) ** 2.2) * shade) for v in bytes.fromhex(hex_code))


def add_vert(p: Vector, col: tuple[float, float, float], shade: float = 1.0) -> int:
    colors.append(tuple(min(1.0, max(0.0, c * shade)) for c in col))
    verts.append((float(p.x), float(p.y), float(p.z)))
    return len(verts) - 1


def add_box(
    cx: float, cy: float, cz: float,
    sx: float, sy: float, sz: float,
    hex_code: str,
    rot=(0.0, 0.0, 0.0),
    shade_top: float = 1.08,
    shade_bot: float = 0.72,
):
    m = Matrix.Translation((cx, cy, cz)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    hx, hy, hz = sx * 0.5, sy * 0.5, sz * 0.5
    corners = [
        Vector((-hx, -hy, -hz)), Vector((hx, -hy, -hz)), Vector((hx, hy, -hz)), Vector((-hx, hy, -hz)),
        Vector((-hx, -hy, hz)), Vector((hx, -hy, hz)), Vector((hx, hy, hz)), Vector((-hx, hy, hz)),
    ]
    base_col = tint(hex_code)
    idx = [add_vert(m @ c, base_col, shade_top if c.z > 0 else shade_bot) for c in corners]
    faces.extend([
        (idx[0], idx[3], idx[2], idx[1]),
        (idx[4], idx[5], idx[6], idx[7]),
        (idx[0], idx[1], idx[5], idx[4]),
        (idx[1], idx[2], idx[6], idx[5]),
        (idx[2], idx[3], idx[7], idx[6]),
        (idx[3], idx[0], idx[4], idx[7]),
    ])


def add_cyl(
    cx: float, cy: float, cz: float,
    r_bot: float, r_top: float, height: float,
    segs: int, hex_code: str,
    rot=(0.0, 0.0, 0.0), cap_top=True, cap_bot=True,
):
    m = Matrix.Translation((cx, cy, cz)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    base_col = tint(hex_code)
    hz = height * 0.5
    bot = [add_vert(m @ Vector((math.cos(tau * k / segs) * r_bot, math.sin(tau * k / segs) * r_bot, -hz)), base_col, 0.76 + 0.14 * math.sin(k)) for k in range(segs)]
    top = [add_vert(m @ Vector((math.cos(tau * k / segs) * r_top, math.sin(tau * k / segs) * r_top, hz)), base_col, 1.05 + 0.08 * math.cos(k)) for k in range(segs)]
    for k in range(segs):
        faces.append((bot[k - 1], bot[k], top[k], top[k - 1]))
    if cap_bot and r_bot > 0.001:
        faces.append(tuple(reversed(bot)))
    if cap_top and r_top > 0.001:
        faces.append(tuple(top))


def add_cone(cx: float, cy: float, cz: float, r: float, height: float, segs: int, hex_code: str, rot=(0.0, 0.0, 0.0)):
    m = Matrix.Translation((cx, cy, cz)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    base_col = tint(hex_code)
    hz = height * 0.5
    ring = [add_vert(m @ Vector((math.cos(tau * k / segs) * r, math.sin(tau * k / segs) * r, -hz)), base_col, 0.82) for k in range(segs)]
    apex = add_vert(m @ Vector((0, 0, hz)), base_col, 1.15)
    for k in range(segs):
        faces.append((ring[k - 1], ring[k], apex))
    faces.append(tuple(reversed(ring)))


def add_tube(pts: list[Vector], radii: list[float], segs: int, hex_code: str):
    base_col = tint(hex_code)
    rings = []
    u = Vector((1, 0, 0))
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        u = t.orthogonal().normalized() if not rings else (u - t * u.dot(t)).normalized()
        v = t.cross(u)
        ring = []
        for k in range(segs):
            a = tau * k / segs
            ring.append(add_vert(p + (u * math.cos(a) + v * math.sin(a)) * radii[i], base_col, 0.78 + 0.28 * (k % 2)))
        if rings:
            prev = rings[-1]
            for k in range(segs):
                faces.append((prev[k - 1], prev[k], ring[k], ring[k - 1]))
        rings.append(ring)
    faces.append(tuple(rings[0][::-1]))
    faces.append(tuple(rings[-1]))


def add_gable_roof(
    cx: float, cy: float, cz: float,
    length: float, width: float, height: float,
    roof_hex: str, gable_hex: str,
    overhang_x: float = 0.48, overhang_y: float = 0.52,
    ridge_hex: str = "4a3425",
):
    """Pitched gable roof with thick overhanging eaves, ridge beam and solid gable triangles."""
    lx = length * 0.5
    wy = width * 0.5
    ox = lx + overhang_x
    oy = wy + overhang_y
    slope_ang = math.atan2(height, oy)
    slope_len = math.hypot(oy, height)
    thick = 0.14

    # Solid gable end walls filling the triangular attics
    col_g = tint(gable_hex)
    for sx in (-1, 1):
        gx = sx * lx
        v0 = add_vert(Vector((gx, -wy, cz)), col_g, 0.88)
        v1 = add_vert(Vector((gx, wy, cz)), col_g, 0.88)
        v2 = add_vert(Vector((gx, 0.0, cz + height)), col_g, 1.05)
        if sx > 0:
            faces.append((v0, v1, v2))
        else:
            faces.append((v0, v2, v1))

    # Two overhanging roof slopes meeting at ridge
    drop = math.tan(slope_ang) * overhang_y
    mid_z = cz + (height - drop) * 0.5 + 0.05
    for sy in (-1, 1):
        add_box(
            cx, cy + sy * oy * 0.5, mid_z,
            ox * 2.0, slope_len + 0.12, thick,
            roof_hex,
            rot=(-sy * slope_ang, 0.0, 0.0),
            shade_top=1.12, shade_bot=0.68,
        )
    # Ridge beam & fascia rafters
    add_box(cx, cy, cz + height + 0.06, ox * 2.0 + 0.08, 0.18, 0.18, ridge_hex)
    for px in (-lx + 0.15, 0.0, lx - 0.15):
        add_box(cx + px, cy, cz + 0.02, 0.12, oy * 1.94, 0.12, ridge_hex)


def add_framed_window(
    bx: float, by: float, bz: float,
    w: float, h: float,
    face_axis: str = "+Y",
    frame_hex: str = "5a3e29",
):
    """Add a protruding timber window frame, sill, center mullion and record glass pane in Three.js coords."""
    if face_axis in ("+Y", "-Y"):
        sy = 1.0 if face_axis == "+Y" else -1.0
        wy = by + sy * 0.04
        add_box(bx, wy, bz + h * 0.5 + 0.05, w + 0.18, 0.12, 0.09, frame_hex)
        add_box(bx, wy + sy * 0.02, bz - h * 0.5 - 0.05, w + 0.24, 0.16, 0.09, frame_hex)
        add_box(bx - w * 0.5 - 0.05, wy, bz, 0.09, 0.11, h + 0.06, frame_hex)
        add_box(bx + w * 0.5 + 0.05, wy, bz, 0.09, 0.11, h + 0.06, frame_hex)
        add_box(bx, wy + sy * 0.01, bz, 0.05, 0.08, h, frame_hex)
        # Three.js coords: x = bx, y = bz, z = -by; Three.js PlaneGeometry faces +Z by default,
        # so +Y in Blender (-Z in Three) needs rotY = PI; -Y in Blender (+Z in Three) needs rotY = 0.
        rot_y = math.pi if sy > 0 else 0.0
        current_windows.append([round(bx, 3), round(bz, 3), round(-(by + sy * 0.03), 3), round(w, 3), round(h, 3), round(rot_y, 4)])
    else:
        sx = 1.0 if face_axis == "+X" else -1.0
        wx = bx + sx * 0.04
        add_box(wx, by, bz + h * 0.5 + 0.05, 0.12, w + 0.18, 0.09, frame_hex)
        add_box(wx + sx * 0.02, by, bz - h * 0.5 - 0.05, 0.16, w + 0.24, 0.09, frame_hex)
        add_box(wx, by - w * 0.5 - 0.05, bz, 0.11, 0.09, h + 0.06, frame_hex)
        add_box(wx, by + w * 0.5 + 0.05, bz, 0.11, 0.09, h + 0.06, frame_hex)
        add_box(wx + sx * 0.01, by, bz, 0.08, 0.05, h, frame_hex)
        rot_y = math.pi * 0.5 if sx > 0 else -math.pi * 0.5
        current_windows.append([round(bx + sx * 0.03, 3), round(bz, 3), round(-by, 3), round(w, 3), round(h, 3), round(rot_y, 4)])


def add_door(bx: float, by: float, bz: float, w: float, h: float, sy: float = 1.0, door_hex: str = "5a3b25", frame_hex: str = "3d281a"):
    wy = by + sy * 0.04
    add_box(bx, wy, bz + h * 0.5, w, 0.09, h, door_hex)
    add_box(bx - w * 0.5 - 0.05, wy, bz + h * 0.5, 0.09, 0.12, h + 0.06, frame_hex)
    add_box(bx + w * 0.5 + 0.05, wy, bz + h * 0.5, 0.09, 0.12, h + 0.06, frame_hex)
    add_box(bx, wy, bz + h + 0.05, w + 0.20, 0.13, 0.10, frame_hex)
    add_box(bx, by + sy * 0.32, bz - 0.05, w + 0.45, 0.55, 0.14, "8b847a")  # stone step


# ---------------------------------------------------------------------------
# 3 Chilean Vernacular Houses (flanking Diorama Villages)

def build_house_valley():
    # Stone plinth + cream-ochre walls + timber corner posts + terracotta gable + front corredor
    w, d, h = 5.4, 4.2, 2.75
    add_box(0, 0, 0.24, w + 0.34, d + 0.34, 0.48, "7f7970")  # stone plinth
    add_box(0, 0, 0.48 + h * 0.5, w, d, h, "ede2ce")  # stucco walls
    for px in (-w * 0.5, w * 0.5):
        for py in (-d * 0.5, d * 0.5):
            add_box(px, py, 0.48 + h * 0.5, 0.18, 0.18, h, "5a3f2b")  # corner timber posts
    add_gable_roof(0, 0, 0.48 + h, w, d, 1.75, "b0533c", "e3d5be", overhang_x=0.52, overhang_y=0.58)
    # Front covered corredor (+Y = river side)
    add_box(0, d * 0.5 + 0.85, 0.18, w + 0.2, 1.7, 0.36, "7a5a3d")  # timber porch deck
    add_box(0, d * 0.5 + 0.88, 2.38, w + 0.72, 1.85, 0.12, "8e4230", rot=(-0.22, 0, 0))  # porch awning
    for px in (-w * 0.46, -w * 0.14, w * 0.18, w * 0.46):
        add_cyl(px, d * 0.5 + 1.56, 1.28, 0.08, 0.08, 2.0, 6, "5a3f2b")
    add_box(w * 0.22, d * 0.5 + 1.56, 0.82, w * 0.54, 0.08, 0.08, "5a3f2b")  # porch rail
    # Chimney
    add_box(-w * 0.28, -d * 0.22, 0.48 + h + 1.35, 0.55, 0.55, 1.65, "8e4f3e")
    add_box(-w * 0.28, -d * 0.22, 0.48 + h + 2.20, 0.68, 0.68, 0.12, "6b3d30")
    # Door & framed windows
    add_door(-w * 0.24, d * 0.5, 0.48, 0.92, 1.85, sy=1.0)
    add_framed_window(w * 0.20, d * 0.5, 1.75, 0.95, 0.95, "+Y")
    add_framed_window(0.0, -d * 0.5, 1.75, 1.05, 0.90, "-Y")
    add_framed_window(w * 0.5, 0.0, 1.75, 0.85, 0.85, "+X")


def build_house_cabin():
    # Cedar timber cabin with stone footing, steep shingle gable, dormer & firewood shelter
    w, d, h = 4.8, 3.9, 2.55
    add_box(0, 0, 0.20, w + 0.28, d + 0.28, 0.40, "6e6963")
    add_box(0, 0, 0.40 + h * 0.5, w, d, h, "b7885a")
    for px in (-w * 0.5, w * 0.5):
        for py in (-d * 0.5, d * 0.5):
            add_box(px, py, 0.40 + h * 0.5, 0.16, 0.16, h, "4f3724")
    add_gable_roof(0, 0, 0.40 + h, w, d, 2.15, "5c4033", "9d7148", overhang_x=0.45, overhang_y=0.52)
    # Dormer (lucarna) facing the river
    add_box(0.3, d * 0.24, 0.40 + h + 0.85, 1.35, 1.2, 0.95, "b7885a")
    add_gable_roof(0.3, d * 0.24, 0.40 + h + 1.32, 1.35, 1.2, 0.55, "5c4033", "9d7148", overhang_x=0.18, overhang_y=0.22)
    add_framed_window(0.3, d * 0.24 + 0.60, 0.40 + h + 0.88, 0.62, 0.58, "+Y")
    # Small porch & steps
    add_box(-0.9, d * 0.5 + 0.65, 0.16, 2.0, 1.3, 0.32, "6b4b32")
    add_door(-0.9, d * 0.5, 0.40, 0.86, 1.78, sy=1.0)
    add_framed_window(1.15, d * 0.5, 1.55, 0.90, 0.85, "+Y")
    add_framed_window(-w * 0.5, 0.0, 1.55, 0.78, 0.78, "-X")
    # Firewood shed on side
    add_box(w * 0.5 + 0.42, -0.2, 0.85, 0.82, 1.8, 0.08, "5c4033", rot=(0, 0.32, 0))
    add_box(w * 0.5 + 0.36, -0.2, 0.40, 0.62, 1.4, 0.48, "7c5636")
    # Chimney
    add_box(-1.55, -0.5, 0.40 + h + 1.6, 0.48, 0.48, 1.55, "635e59")


def build_house_cottage():
    # Two-story compact cottage: stone plinth, cream plaster ground floor, timber upper gable & balcony
    w, d = 4.6, 4.0
    add_box(0, 0, 0.22, w + 0.3, d + 0.3, 0.44, "79736b")
    add_box(0, 0, 0.44 + 1.25, w, d, 2.50, "efe5d4")
    add_box(0, 0, 0.44 + 2.55, w + 0.16, d + 0.16, 0.14, "593d29")  # belt beam
    add_box(0, 0, 0.44 + 3.25, w - 0.1, d - 0.1, 1.30, "a6784f")  # upper timber story
    add_gable_roof(0, 0, 0.44 + 3.90, w - 0.1, d - 0.1, 1.65, "8e4434", "966942", overhang_x=0.48, overhang_y=0.52)
    # River-facing upper balcony
    add_box(0, d * 0.5 + 0.52, 0.44 + 2.52, 2.6, 1.04, 0.14, "6e4c32")
    for px in (-1.2, 0.0, 1.2):
        add_box(px, d * 0.5 + 0.98, 0.44 + 2.98, 0.09, 0.09, 0.85, "593d29")
    add_box(0, d * 0.5 + 0.98, 0.44 + 3.38, 2.62, 0.10, 0.09, "593d29")
    add_door(-0.95, d * 0.5, 0.44, 0.88, 1.82, sy=1.0)
    add_framed_window(0.95, d * 0.5, 1.65, 0.92, 0.90, "+Y")
    add_framed_window(0.0, d * 0.5 - 0.05, 0.44 + 3.28, 0.88, 0.78, "+Y")
    add_framed_window(w * 0.5, 0.0, 1.65, 0.82, 0.82, "+X")
    add_box(1.3, -0.7, 0.44 + 3.9 + 1.1, 0.50, 0.50, 1.5, "854839")


# ---------------------------------------------------------------------------
# 5 Self-Contained Experience Hero Structures (no generic colliding boathouse!)

def build_station_tres60():
    # Telemetry hall with clerestory roof + twin ribbed steel silos + elevated pipe bridge
    add_box(-1.6, 0, 0.24, 6.4, 4.8, 0.48, "6a7178")  # concrete pad
    add_box(-1.6, 0, 0.48 + 1.6, 5.8, 4.2, 3.2, "dde4e8")  # control hall
    add_gable_roof(-1.6, 0, 0.48 + 3.2, 5.8, 4.2, 1.35, "3d7ea6", "cdd6dc", overhang_x=0.45, overhang_y=0.45)
    add_box(-1.6, 0, 0.48 + 3.95, 2.8, 1.4, 0.7, "eef3f6")  # monitor clerestory
    add_framed_window(-1.6, 2.1, 2.15, 2.2, 1.0, "+Y", "364652")
    add_door(-3.7, 2.1, 0.48, 0.9, 1.9, sy=1.0, door_hex="3d7ea6", frame_hex="2a3640")
    # Twin industrial silos with ring ribs & walkways
    for j in range(2):
        sx = 3.1 + j * 2.35
        h = 5.4 + j * 1.1
        add_cyl(sx, -0.3, h * 0.5 + 0.2, 0.92, 0.92, h, 12, "9eb2b5")
        for rz in (1.4, 3.0, 4.5):
            add_cyl(sx, -0.3, rz, 0.98, 0.98, 0.14, 12, "4a5b63")
        add_cone(sx, -0.3, h + 0.68, 1.0, 0.95, 12, "3d7ea6")
    # Overhead pipe & catwalk linking hall to silos
    add_box(1.6, -0.3, 3.85, 4.8, 0.85, 0.16, "46555e")
    add_cyl(1.6, -0.3, 4.65, 0.18, 0.18, 4.8, 8, "d47244", rot=(0, math.pi * 0.5, 0))


def build_station_tecton():
    # Open-lattice 4-chord tower crane + 2-story timber/concrete construction frame
    # Concrete base pad & site office trailer
    add_box(-2.4, -0.2, 0.22, 6.0, 4.6, 0.44, "797e82")
    add_box(-2.4, -0.2, 0.44 + 1.35, 5.4, 4.0, 2.7, "efe6d6")
    add_gable_roof(-2.4, -0.2, 0.44 + 2.7, 5.4, 4.0, 1.1, "c0703a", "e2d8c6", overhang_x=0.38, overhang_y=0.38)
    add_framed_window(-1.8, 1.8, 1.85, 1.8, 0.9, "+Y", "4e3b2e")
    add_door(-4.1, 1.8, 0.44, 0.85, 1.8, sy=1.0)
    # 2-story construction frame beside crane
    add_box(3.4, -0.6, 0.20, 4.4, 3.4, 0.40, "808488")
    for cx in (1.5, 3.4, 5.3):
        for cy in (-2.0, 0.8):
            add_box(cx, cy, 2.3, 0.20, 0.20, 4.2, "a87648")
    add_box(3.4, -0.6, 2.3, 4.1, 3.1, 0.18, "8c613b")
    add_box(3.4, -0.6, 4.35, 4.1, 3.1, 0.18, "8c613b")
    # Open-lattice tower crane (4 corner chords + cross bracing)
    tx, ty = 4.2, 1.6
    add_box(tx, ty, 0.38, 1.9, 1.9, 0.76, "757a80")
    for lx in (-0.36, 0.36):
        for ly in (-0.36, 0.36):
            add_box(tx + lx, ty + ly, 5.4, 0.10, 0.10, 9.6, "e6a43c")
    for rz in range(1, 9):
        z = 0.8 + rz * 1.05
        add_box(tx, ty, z, 0.82, 0.82, 0.07, "d6922e")
    add_box(tx, ty, 10.45, 0.95, 0.95, 0.85, "3a4248")  # cab
    add_box(tx - 3.2, ty, 10.95, 12.6, 0.62, 0.46, "e6a43c")  # main jib
    add_box(tx + 3.4, ty, 10.75, 2.1, 0.95, 0.88, "636970")  # counterweight
    add_cone(tx, ty, 11.75, 0.42, 1.3, 4, "d6922e", rot=(0, 0, math.pi * 0.25))  # cathead
    add_cyl(tx - 7.8, ty, 8.6, 0.045, 0.045, 4.5, 5, "31363b")  # hoist cable
    add_box(tx - 7.8, ty, 6.2, 1.7, 0.85, 0.65, "b07544")  # suspended timber load


def build_station_csiro():
    # Elevated timber hydro-research station on pilings + deck + solar + anemometer mast
    add_box(0, 0, 1.15, 7.6, 5.8, 0.24, "7c5c3e")  # elevated deck
    for px in (-3.4, 0.0, 3.4):
        for py in (-2.5, 2.5):
            add_cyl(px, py, 0.58, 0.14, 0.16, 1.25, 6, "523b28")
    add_box(-0.6, 0.2, 1.27 + 1.5, 5.8, 4.0, 3.0, "ebe5d8")  # research cabin
    add_gable_roof(-0.6, 0.2, 1.27 + 3.0, 5.8, 4.0, 1.35, "3c6678", "dcd5c6", overhang_x=0.45, overhang_y=0.48)
    add_framed_window(0.8, 2.2, 2.85, 1.5, 0.92, "+Y", "3e5563")
    add_door(-2.2, 2.2, 1.27, 0.88, 1.85, sy=1.0, door_hex="3c6678")
    # Solar panel on roof & weather mast on deck
    add_box(0.8, 1.0, 1.27 + 3.85, 1.8, 1.15, 0.08, "244c78", rot=(-0.56, 0, 0))
    add_cyl(2.9, 1.8, 3.4, 0.10, 0.07, 4.4, 6, "cdd5d9")
    add_box(2.9, 1.8, 5.4, 1.1, 0.06, 0.06, "566066")
    for sx in (-0.5, 0.5):
        add_cyl(2.9 + sx, 1.8, 5.56, 0.08, 0.05, 0.22, 6, "e4a448")


def build_station_didactate():
    # Unified EdTech campus pavilion: arched cloister wing + integrated clock-bell tower
    add_box(0, 0, 0.24, 9.2, 5.6, 0.48, "7d776e")  # stone terrace
    # Main pavilion wing
    add_box(1.1, 0, 0.48 + 1.65, 6.2, 4.6, 3.3, "efe4cf")
    add_gable_roof(1.1, 0, 0.48 + 3.3, 6.2, 4.6, 1.65, "8e4a3b", "e2d5bd", overhang_x=0.45, overhang_y=0.52)
    # Cloister arcade front
    add_box(1.1, 2.85, 0.48 + 2.3, 6.0, 1.25, 0.14, "783f32", rot=(-0.2, 0, 0))
    for px in (-1.5, 0.2, 1.9, 3.6):
        add_cyl(px, 3.35, 1.55, 0.11, 0.11, 2.15, 8, "63442e")
    add_framed_window(2.4, 2.3, 2.25, 1.4, 1.05, "+Y", "4e3b2d")
    add_door(0.0, 2.3, 0.48, 1.15, 2.0, sy=1.0, door_hex="5a3b26")
    # Integrated clock tower on upstream corner (no collision!)
    tx = -3.1
    add_box(tx, 0, 0.48 + 3.1, 2.8, 2.8, 6.2, "e6cba3")
    add_box(tx, 0, 0.48 + 6.25, 3.05, 3.05, 0.28, "7a5cc7")
    add_cone(tx, 0, 0.48 + 7.65, 2.15, 2.6, 4, "684cb0", rot=(0, 0, math.pi * 0.25))
    add_cyl(tx, 1.44, 0.48 + 4.9, 0.72, 0.72, 0.14, 14, "fff0d4", rot=(math.pi * 0.5, 0, 0))  # clock face
    add_framed_window(tx, 1.4, 0.48 + 2.5, 0.85, 1.1, "+Y", "4e3b2d")


def build_station_yom():
    # Dispatch hub: office building + cantilevered loading canopy + proportioned field delivery van
    add_box(0, 0, 0.22, 10.6, 5.4, 0.44, "73787d")  # concrete apron
    # Operations hub building
    add_box(-2.2, -0.3, 0.44 + 1.65, 5.4, 4.2, 3.3, "ece4d5")
    add_gable_roof(-2.2, -0.3, 0.44 + 3.3, 5.4, 4.2, 1.4, "566678", "ded4c2", overhang_x=0.45, overhang_y=0.48)
    add_framed_window(-2.2, 1.8, 2.2, 2.1, 1.0, "+Y", "36434f")
    add_door(-4.1, 1.8, 0.44, 0.9, 1.9, sy=1.0, door_hex="6c4cf0")
    # Loading bay canopy + stacked dispatch pallets
    add_box(3.0, 0.2, 3.1, 4.8, 3.4, 0.22, "6c4cf0")
    for px in (1.0, 5.0):
        for py in (-1.2, 1.5):
            add_cyl(px, py, 1.75, 0.11, 0.11, 2.65, 6, "3c4652")
    add_box(1.5, -0.6, 0.85, 0.95, 0.95, 0.8, "b88a56")  # cargo crate
    add_box(1.5, -0.6, 1.55, 0.75, 0.75, 0.6, "c99c68")
    # Proportioned delivery van parked under canopy (facing downstream +X)
    vx, vy = 3.1, 0.7
    add_box(vx - 0.35, vy, 1.25, 2.6, 1.55, 1.35, "f5f0e8")  # cargo body
    add_box(vx - 0.35, vy, 1.15, 2.64, 1.59, 0.22, "6c4cf0")  # YOM brand stripe
    add_box(vx + 1.25, vy, 0.98, 0.95, 1.48, 0.85, "eae3d7")  # hood/cab
    add_box(vx + 1.08, vy, 1.46, 0.62, 1.38, 0.56, "406278", rot=(0, -0.25, 0))  # angled windshield
    for wx in (vx - 1.1, vx + 1.15):
        for wy in (vy - 0.78, vy + 0.78):
            add_cyl(wx, wy, 0.68, 0.34, 0.34, 0.20, 10, "23272c", rot=(math.pi * 0.5, 0, 0))
    # Route pin beacon
    add_cyl(5.4, 1.6, 2.1, 0.09, 0.09, 3.4, 6, "3a444e")
    add_cone(5.4, 1.6, 4.15, 0.58, 1.0, 10, "ff9e52", rot=(math.pi, 0, 0))


# ---------------------------------------------------------------------------
# 8 Project Lantern Sculptures (bold ~1.6 m tall glowing silhouettes)

def build_emblem_loop():
    add_box(0, 0, 0.42, 0.44, 0.34, 0.84, "8a6242")
    add_box(0, 0, 0.92, 0.84, 0.64, 0.08, "a87b56", rot=(0.42, 0, 0))
    add_box(-0.22, 0.03, 0.98, 0.38, 0.52, 0.07, "fff5e0", rot=(0.42, -0.16, 0))
    add_box(0.22, 0.03, 0.98, 0.38, 0.52, 0.07, "fff5e0", rot=(0.42, 0.16, 0))
    add_box(0, 0.02, 0.96, 0.08, 0.52, 0.08, "f39a4b", rot=(0.42, 0, 0))


def build_emblem_loomwool():
    for sx in (-0.46, 0.46):
        add_box(sx, 0, 0.72, 0.10, 0.14, 1.44, "8a5e3b")
    add_box(0, 0, 0.08, 1.06, 0.20, 0.12, "6e482b")
    add_box(0, 0, 1.38, 1.06, 0.16, 0.12, "6e482b")
    for k, col in enumerate(["f7a06d", "ffe08f", "96d6b8", "f2846b", "fff2d9"]):
        add_box(0, 0, 0.34 + k * 0.19, 0.82, 0.06, 0.15, col)
    for k in range(-2, 3):
        add_box(k * 0.16, 0.04, 0.75, 0.028, 0.028, 1.12, "fff6e3")


def build_emblem_un_pituto():
    add_box(0, 0, 0.24, 0.92, 0.48, 0.42, "e26c4c")
    add_box(0, 0, 0.48, 0.96, 0.52, 0.08, "b3462c")
    add_box(-0.03, 0.06, 0.98, 0.09, 0.07, 0.95, "b07d4f", rot=(0, 0.62, 0))
    add_box(0.26, 0.06, 1.24, 0.34, 0.13, 0.13, "eef2f5", rot=(0, 0.62, 0))
    add_box(0.03, -0.06, 0.98, 0.09, 0.06, 0.92, "dce4ea", rot=(0, -0.62, 0))


def build_emblem_didactate():
    add_box(-0.24, 0, 0.20, 0.44, 0.58, 0.08, "fff4df", rot=(0.1, -0.22, 0))
    add_box(0.24, 0, 0.20, 0.44, 0.58, 0.08, "fff4df", rot=(0.1, 0.22, 0))
    add_box(0, 0, 0.14, 0.94, 0.60, 0.07, "6b55b8")
    nodes = [(0, 0, 0.72, "b396ff"), (-0.30, 0.12, 1.08, "ffd080"), (0.30, -0.10, 1.12, "9ee3ff"), (0.02, 0.06, 1.42, "fff2b8")]
    for nx, ny, nz, col in nodes:
        add_cyl(nx, ny, nz, 0.13, 0.13, 0.16, 8, col)
    add_tube([Vector((0, 0, 0.22)), Vector((0, 0, 0.72)), Vector((-0.30, 0.12, 1.08))], [0.025, 0.025, 0.02], 4, "ede6ff")
    add_tube([Vector((0, 0, 0.72)), Vector((0.30, -0.10, 1.12)), Vector((0.02, 0.06, 1.42))], [0.025, 0.022, 0.02], 4, "ede6ff")


def build_emblem_nowinvest():
    add_box(0, 0, 0.08, 1.05, 0.42, 0.12, "364c63")
    bars = [(-0.34, 0.38, "6cb0c2"), (-0.11, 0.64, "7fd1bf"), (0.11, 0.90, "9ee8b4"), (0.34, 1.24, "ffd078")]
    for bx, h, col in bars:
        add_box(bx, 0, 0.14 + h * 0.5, 0.15, 0.15, h, col)
    add_tube([Vector((-0.36, 0.15, 0.54)), Vector((-0.11, 0.15, 0.80)), Vector((0.11, 0.15, 1.06)), Vector((0.36, 0.15, 1.44))], [0.032, 0.032, 0.032, 0.032], 5, "fff0b3")


def build_emblem_hope():
    add_box(0, 0, 0.16, 1.18, 0.36, 0.18, "fff7e8", rot=(0.18, 0, 0))
    add_cone(0.66, 0, 0.18, 0.17, 0.32, 6, "3c7ca3", rot=(0.18, math.pi * 0.5, 0))
    add_cyl(0, 0, 0.92, 0.03, 0.02, 1.48, 6, "94663c", rot=(0.18, 0, 0))
    col_sail = tint("fff6de")
    v0 = add_vert(Vector((0.02, -0.02, 0.32)), col_sail, 1.0)
    v1 = add_vert(Vector((-0.48, -0.18, 0.36)), col_sail, 0.94)
    v2 = add_vert(Vector((0.0, -0.28, 1.62)), col_sail, 1.15)
    faces.append((v0, v1, v2))
    j0 = add_vert(Vector((0.05, -0.02, 0.32)), tint("ffe8b8"), 0.98)
    j1 = add_vert(Vector((0.62, -0.02, 0.26)), tint("ffe8b8"), 0.92)
    j2 = add_vert(Vector((0.02, -0.26, 1.44)), tint("ffe8b8"), 1.12)
    faces.append((j0, j2, j1))


def build_emblem_the_right_life():
    add_box(0, 0, 0.08, 1.18, 0.58, 0.16, "757b87")
    add_box(-0.38, 0, 0.68, 0.24, 0.32, 1.05, "9ea5b2")
    add_box(0.38, 0, 0.68, 0.24, 0.32, 1.05, "9ea5b2")
    add_box(0, 0, 1.28, 1.08, 0.36, 0.24, "b2b8c4")
    add_gable_roof(0, 0, 1.40, 1.12, 0.38, 0.28, "888e9c", "888e9c", overhang_x=0.05, overhang_y=0.05)
    add_box(0, 0, 0.68, 0.48, 0.08, 0.88, "a8e2ff", shade_top=1.4, shade_bot=1.2)


def build_emblem_lontra():
    add_box(0, 0, 0.07, 1.04, 0.46, 0.12, "856347")
    add_cyl(-0.10, 0, 0.34, 0.23, 0.19, 0.62, 8, "7d583e", rot=(0, 1.25, 0))
    add_cyl(0.22, 0, 0.62, 0.18, 0.15, 0.34, 8, "8f674b", rot=(0, 0.35, 0))
    add_cyl(0.28, 0, 0.56, 0.12, 0.11, 0.20, 7, "edd6b9", rot=(0, 1.3, 0))
    add_cone(-0.52, 0, 0.22, 0.12, 0.56, 6, "664631", rot=(0, -1.35, 0))
    add_box(0.41, 0, 0.64, 0.06, 0.07, 0.06, "241d19")


# ---------------------------------------------------------------------------
# Story Cairn Props, Cinema, Lighthouse Keeper & Fauna

def build_cairn_easel():
    add_box(-0.22, 0, 0.85, 0.06, 0.06, 1.75, "7a5436", rot=(0.14, 0.15, 0))
    add_box(0.22, 0, 0.85, 0.06, 0.06, 1.75, "7a5436", rot=(0.14, -0.15, 0))
    add_box(0, -0.35, 0.82, 0.06, 0.06, 1.65, "63422a", rot=(-0.32, 0, 0))
    add_box(0, 0.08, 1.15, 0.76, 0.05, 0.60, "f5efe3", rot=(0.14, 0, 0))
    add_box(0, 0.11, 1.16, 0.62, 0.03, 0.46, "6aa1c7", rot=(0.14, 0, 0))


def build_cairn_kiosk():
    add_box(0, 0, 0.38, 0.88, 0.56, 0.76, "996c45")
    add_box(-0.22, 0, 0.82, 0.24, 0.32, 0.18, "e66c57")
    add_box(0.18, 0, 0.82, 0.26, 0.32, 0.18, "f2c66d")
    for sx in (-0.40, 0.40):
        add_box(sx, 0, 1.15, 0.05, 0.05, 0.80, "5b412d")
    add_box(0, 0, 1.56, 1.0, 0.68, 0.08, "d95843", rot=(0.18, 0, 0))


def build_cairn_techo():
    for px in (-0.42, 0.42):
        for py in (-0.34, 0.34):
            add_cyl(px, py, 0.22, 0.05, 0.05, 0.44, 6, "563c28")
    add_box(0, 0, 0.46, 0.98, 0.82, 0.08, "7c593d")
    add_box(0, 0, 0.86, 0.88, 0.74, 0.72, "b78c5e")
    add_gable_roof(0, 0, 1.22, 0.98, 0.86, 0.38, "3f7399", "b78c5e", overhang_x=0.10, overhang_y=0.12)


def build_cinema_bench():
    # Slatted timber park bench with 4 legs and angled backrest (faces -Y toward screen)
    for lx in (-1.05, 1.05):
        for ly in (-0.22, 0.22):
            add_box(lx, ly, 0.22, 0.08, 0.08, 0.44, "423124")
        add_box(lx, 0.26, 0.66, 0.08, 0.08, 0.56, "423124", rot=(0.18, 0, 0))
    for sy in (-0.18, 0.0, 0.18):
        add_box(0, sy, 0.45, 2.4, 0.14, 0.06, "856142")
    for sz in (0.64, 0.84):
        add_box(0, 0.28 + (sz - 0.64) * 0.18, sz, 2.4, 0.06, 0.14, "856142", rot=(0.18, 0, 0))


def build_cinema_projector():
    for ang in (0, 2.09, 4.19):
        dx, dy = math.cos(ang) * 0.42, math.sin(ang) * 0.42
        add_tube([Vector((0, 0, 1.60)), Vector((dx, dy, 0.0))], [0.036, 0.025], 5, "363940")
    add_box(0, 0, 1.78, 0.76, 0.48, 0.50, "2b2e35")
    add_cyl(0.42, 0, 1.78, 0.11, 0.16, 0.28, 8, "969ea8", rot=(0, math.pi * 0.5, 0))
    for rx in (-0.16, 0.16):
        add_cyl(rx, 0, 2.20, 0.24, 0.24, 0.07, 10, "5b616e", rot=(math.pi * 0.5, 0, 0))


def build_lighthouse_keeper():
    # Detailed coastal keeper's cottage beside lighthouse
    w, d, h = 5.0, 4.0, 2.6
    add_box(0, 0, 0.24, w + 0.34, d + 0.34, 0.48, "6e6a66")
    add_box(0, 0, 0.48 + h * 0.5, w, d, h, "eee7db")
    add_gable_roof(0, 0, 0.48 + h, w, d, 1.75, "9c352c", "e4dcd0", overhang_x=0.45, overhang_y=0.50)
    add_box(-1.5, -0.6, 0.48 + h + 1.3, 0.54, 0.54, 1.5, "8e352c")
    add_box(0.5, d * 0.5 + 0.55, 0.18, 2.2, 1.1, 0.36, "6d5239")
    add_door(-0.6, d * 0.5, 0.48, 0.88, 1.82, sy=1.0, door_hex="8c2e26")
    add_framed_window(1.25, d * 0.5, 1.75, 0.92, 0.90, "+Y", "4e3829")
    add_framed_window(1.25, -d * 0.5, 1.75, 0.92, 0.90, "-Y", "4e3829")
    add_framed_window(-w * 0.5, 0.0, 1.75, 0.82, 0.82, "-X", "4e3829")


def build_condor():
    add_cyl(0, 0, 0, 0.18, 0.14, 1.15, 8, "241f2c", rot=(math.pi * 0.5, 0, 0))
    add_cyl(0, 0.56, 0.02, 0.15, 0.15, 0.18, 8, "f2ede2", rot=(math.pi * 0.5, 0, 0))
    add_cone(0, 0.75, 0.02, 0.11, 0.34, 6, "3c3040", rot=(-math.pi * 0.5, 0, 0))
    for side in (-1, 1):
        add_box(side * 1.15, 0.06, 0.14, 2.2, 0.68, 0.05, "2b2435", rot=(0, -side * 0.12, -side * 0.15))
        add_box(side * 2.38, -0.08, 0.26, 0.72, 0.46, 0.04, "423a4e", rot=(0, -side * 0.16, -side * 0.32))
        add_box(side * 0.95, 0.12, 0.15, 1.3, 0.22, 0.06, "e7e1d4", rot=(0, -side * 0.12, -side * 0.15))
    add_box(0, -0.68, 0.03, 0.62, 0.46, 0.04, "241f2c")


def build_seagull():
    add_cyl(0, 0, 0, 0.08, 0.06, 0.65, 6, "f6f3ed", rot=(math.pi * 0.5, 0, 0))
    add_cone(0, 0.42, 0.01, 0.05, 0.22, 5, "e7a242", rot=(-math.pi * 0.5, 0, 0))
    for side in (-1, 1):
        add_box(side * 0.46, 0.02, 0.08, 0.85, 0.22, 0.03, "f2efe9", rot=(0, -side * 0.22, -side * 0.12))
        add_box(side * 0.96, -0.08, 0.10, 0.34, 0.16, 0.025, "434c59", rot=(0, side * 0.14, -side * 0.28))


BUILDERS = {
    "house_valley": build_house_valley,
    "house_cabin": build_house_cabin,
    "house_cottage": build_house_cottage,
    "emblem_loop": build_emblem_loop,
    "emblem_loomwool": build_emblem_loomwool,
    "emblem_un_pituto": build_emblem_un_pituto,
    "emblem_didactate": build_emblem_didactate,
    "emblem_nowinvest": build_emblem_nowinvest,
    "emblem_hope": build_emblem_hope,
    "emblem_the_right_life": build_emblem_the_right_life,
    "emblem_lontra": build_emblem_lontra,
    "station_tres60": build_station_tres60,
    "station_tecton": build_station_tecton,
    "station_csiro": build_station_csiro,
    "station_didactate": build_station_didactate,
    "station_yom": build_station_yom,
    "cairn_easel": build_cairn_easel,
    "cairn_kiosk": build_cairn_kiosk,
    "cairn_techo": build_cairn_techo,
    "cinema_bench": build_cinema_bench,
    "cinema_projector": build_cinema_projector,
    "lighthouse_keeper": build_lighthouse_keeper,
    "condor": build_condor,
    "seagull": build_seagull,
}


def pack(name: str, builder) -> tuple[str, list[list[float]]]:
    global verts, colors, faces, current_windows
    verts, colors, faces, current_windows = [], [], [], []
    builder()
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.triangulate(bm, faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    assert not mesh.validate(), f"{name} invalid mesh"
    assert len(mesh.vertices) < 65535, f"{name} exceeds uint16 vertex limit"
    color = mesh.color_attributes.new(name="Tint", type="FLOAT_COLOR", domain="POINT")
    for datum, c in zip(color.data, colors):
        datum.color = (*c, 1.0)
    mesh.update()
    data = bytearray(struct.pack("<H", len(mesh.vertices)))
    for vertex, datum in zip(mesh.vertices, color.data):
        x, y, z = vertex.co
        assert max(abs(x), abs(y), abs(z)) < 30.0, f"{name} exceeds 30m int16 bound"
        data.extend(
            struct.pack(
                "<hhhBBB",
                round(x * 1000),
                round(z * 1000),
                round(-y * 1000),
                *(round(v * 255) for v in datum.color_srgb[:3]),
            )
        )
    for f in mesh.polygons:
        data.extend(struct.pack("<HHH", *f.vertices))
    print(name, len(mesh.polygons), len(data), "wins:", len(current_windows))
    return base64.b64encode(data).decode("ascii"), current_windows


windows_map: dict[str, list[list[float]]] = {}
with (root / "src/scene/propPack.ts").open("w", encoding="utf8", newline="\n") as dest:
    dest.write("// Generated by scripts/props.py in Blender 5.2.\nexport const propPack = {\n")
    for key, fn in BUILDERS.items():
        encoded, wins = pack(key, fn)
        dest.write(f'  {key}: "{encoded}",\n')
        if wins:
            windows_map[key] = wins
    dest.write("} as const;\nexport type PropKey = keyof typeof propPack;\n")
    dest.write("export const propWindows: Partial<Record<PropKey, readonly (readonly [number, number, number, number, number, number])[]>> = ")
    dest.write(json.dumps(windows_map, separators=(",", ":")) + ";\n")
