"""Run with Blender --background --factory-startup --python-exit-code 1 --python scripts/props.py.
Build stylized architectural station props, 8 project lantern emblems, story cairn props,
cinema projector & fauna into a compact indexed mesh pack (src/scene/propPack.ts).
Blender uses Z-up; packer converts to Three.js Y-up in signed millimetres (<30 m bound).
"""
import base64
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
Z = Vector((0, 0, 1))

verts: list[tuple[float, float, float]] = []
colors: list[tuple[float, float, float]] = []
faces: list[tuple[int, ...]] = []


def tint(hex_code: str, shade: float = 1.0) -> tuple[float, float, float]:
    return tuple(min(1.0, ((v / 255.0) ** 2.2) * shade) for v in bytes.fromhex(hex_code))


def add_vert(p: Vector, col: tuple[float, float, float], shade: float = 1.0) -> int:
    colors.append(tuple(min(1.0, max(0.0, c * shade)) for c in col))
    verts.append((float(p.x), float(p.y), float(p.z)))
    return len(verts) - 1


def add_box(cx: float, cy: float, cz: float, sx: float, sy: float, sz: float, hex_code: str, rot=(0.0, 0.0, 0.0), shade_top: float = 1.08, shade_bot: float = 0.72):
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


def add_cyl(cx: float, cy: float, cz: float, r_bot: float, r_top: float, height: float, segs: int, hex_code: str, rot=(0.0, 0.0, 0.0), cap_top=True, cap_bot=True):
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


def add_prism_roof(cx: float, cy: float, cz: float, length: float, width: float, height: float, hex_code: str, rot=(0.0, 0.0, 0.0)):
    m = Matrix.Translation((cx, cy, cz)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    hx, hy = length * 0.5, width * 0.5
    pts = [
        Vector((-hx, -hy, 0)), Vector((hx, -hy, 0)), Vector((hx, hy, 0)), Vector((-hx, hy, 0)),
        Vector((-hx, 0, height)), Vector((hx, 0, height)),
    ]
    col = tint(hex_code)
    v = [add_vert(m @ p, col, 1.12 if p.z > 0 else 0.8) for p in pts]
    faces.extend([
        (v[0], v[3], v[2], v[1]),
        (v[0], v[1], v[5], v[4]),
        (v[2], v[3], v[4], v[5]),
        (v[0], v[4], v[3]),
        (v[1], v[2], v[5]),
    ])


# ---------------------------------------------------------------------------
# 8 Project Lantern Emblems (mounted on each floating raft, ~0.8..1.6 m scale)

def build_emblem_loop():
    # Open entrepreneur manual on an angled timber lectern
    add_box(0, 0, 0.25, 0.34, 0.28, 0.5, "6d4c32")
    add_box(0, 0, 0.55, 0.58, 0.44, 0.06, "8a6242", rot=(0.45, 0, 0))
    add_box(-0.15, 0.02, 0.60, 0.26, 0.36, 0.05, "f4ead5", rot=(0.45, -0.14, 0))
    add_box(0.15, 0.02, 0.60, 0.26, 0.36, 0.05, "f4ead5", rot=(0.45, 0.14, 0))
    add_box(0, 0.01, 0.59, 0.06, 0.36, 0.06, "d97e46", rot=(0.45, 0, 0))


def build_emblem_loomwool():
    # Wooden hand-loom frame with woven colorful yarn bands
    for sx in (-0.34, 0.34):
        add_box(sx, 0, 0.48, 0.07, 0.1, 0.96, "6e482c")
    add_box(0, 0, 0.06, 0.78, 0.14, 0.09, "593922")
    add_box(0, 0, 0.92, 0.78, 0.12, 0.08, "593922")
    for k, col in enumerate(["e58a5c", "f2c97d", "7ea38e", "d96b52", "f0e1c6"]):
        add_box(0, 0, 0.22 + k * 0.13, 0.58, 0.045, 0.11, col)
    for k in range(-2, 3):
        add_box(k * 0.12, 0.03, 0.50, 0.02, 0.02, 0.76, "f5ebd6")


def build_emblem_un_pituto():
    # Compact toolbox with crossed hammer & wrench emblem
    add_box(0, 0, 0.16, 0.66, 0.34, 0.28, "c8533b")
    add_box(0, 0, 0.32, 0.68, 0.36, 0.05, "9b3c28")
    add_box(0, 0, 0.44, 0.06, 0.06, 0.24, "d9c9b4")
    # Crossed tools rising above
    add_box(-0.02, 0.04, 0.66, 0.06, 0.05, 0.62, "8e643f", rot=(0, 0.62, 0))
    add_box(0.18, 0.04, 0.84, 0.24, 0.09, 0.09, "b8c4cc", rot=(0, 0.62, 0))
    add_box(0.02, -0.04, 0.66, 0.06, 0.04, 0.60, "a5b3bd", rot=(0, -0.62, 0))


def build_emblem_didactate():
    # Open book with connected AI knowledge nodes above
    add_box(-0.18, 0, 0.14, 0.32, 0.42, 0.06, "f3ead8", rot=(0.1, -0.22, 0))
    add_box(0.18, 0, 0.14, 0.32, 0.42, 0.06, "f3ead8", rot=(0.1, 0.22, 0))
    add_box(0, 0, 0.10, 0.68, 0.44, 0.05, "4e3f87")
    nodes = [(0, 0, 0.52, "9575f0"), (-0.22, 0.1, 0.76, "f3b768"), (0.22, -0.08, 0.80, "8fd3e8"), (0.02, 0.05, 0.98, "ffe6aa")]
    for nx, ny, nz, col in nodes:
        add_cyl(nx, ny, nz, 0.09, 0.09, 0.11, 8, col)
    add_tube([Vector((0, 0, 0.16)), Vector((0, 0, 0.52)), Vector((-0.22, 0.1, 0.76))], [0.018, 0.018, 0.014], 4, "d4cbe8")
    add_tube([Vector((0, 0, 0.52)), Vector((0.22, -0.08, 0.80)), Vector((0.02, 0.05, 0.98))], [0.018, 0.016, 0.014], 4, "d4cbe8")


def build_emblem_nowinvest():
    # Ascending financial chart bars + trend arrow
    add_box(0, 0, 0.05, 0.76, 0.32, 0.08, "243344")
    bars = [(-0.24, 0.26, "4a8899"), (-0.08, 0.44, "5fa99c"), (0.08, 0.62, "7ec896"), (0.24, 0.86, "f3b768")]
    for bx, h, col in bars:
        add_box(bx, 0, 0.09 + h * 0.5, 0.11, 0.11, h, col)
    add_tube([Vector((-0.26, 0.11, 0.38)), Vector((-0.08, 0.11, 0.56)), Vector((0.08, 0.11, 0.72)), Vector((0.26, 0.11, 0.98))], [0.022, 0.022, 0.022, 0.022], 5, "ffe5a3")


def build_emblem_hope():
    # Heeled miniature sailboat on the lantern raft
    add_box(0, 0, 0.12, 0.88, 0.28, 0.14, "f5efe2", rot=(0.18, 0, 0))
    add_cone(0.49, 0, 0.14, 0.13, 0.24, 6, "2d5d7a", rot=(0.18, math.pi * 0.5, 0))
    add_cyl(0, 0, 0.68, 0.024, 0.016, 1.08, 6, "7a5230", rot=(0.18, 0, 0))
    # Main sail & jib triangles
    col_sail = tint("fff2d4")
    v0 = add_vert(Vector((0.02, -0.02, 0.24)), col_sail, 0.96)
    v1 = add_vert(Vector((-0.36, -0.14, 0.28)), col_sail, 0.90)
    v2 = add_vert(Vector((0.0, -0.22, 1.18)), col_sail, 1.10)
    faces.append((v0, v1, v2))
    j0 = add_vert(Vector((0.04, -0.02, 0.24)), tint("ffe3b0"), 0.95)
    j1 = add_vert(Vector((0.46, -0.02, 0.20)), tint("ffe3b0"), 0.90)
    j2 = add_vert(Vector((0.02, -0.20, 1.05)), tint("ffe3b0"), 1.08)
    faces.append((j0, j2, j1))


def build_emblem_the_right_life():
    # Carved stone portal arch with glowing crystal core
    add_box(0, 0, 0.06, 0.86, 0.44, 0.12, "545861")
    add_box(-0.28, 0, 0.48, 0.18, 0.24, 0.74, "787e88")
    add_box(0.28, 0, 0.48, 0.18, 0.24, 0.74, "787e88")
    add_box(0, 0, 0.90, 0.78, 0.28, 0.18, "8a8f99")
    add_prism_roof(0, 0, 0.99, 0.82, 0.30, 0.20, "676c75")
    add_box(0, 0, 0.48, 0.34, 0.06, 0.62, "8bc9ef", shade_top=1.35, shade_bot=1.15)


def build_emblem_lontra():
    # Stylized Chilean river otter (huillin) perched looking downstream (+X)
    add_box(0, 0, 0.05, 0.74, 0.34, 0.08, "5c432e")
    add_cyl(-0.08, 0, 0.24, 0.17, 0.14, 0.44, 8, "5e402c", rot=(0, 1.25, 0))
    add_cyl(0.16, 0, 0.44, 0.13, 0.11, 0.24, 8, "6e4c36", rot=(0, 0.35, 0))
    add_cyl(0.20, 0, 0.40, 0.09, 0.08, 0.14, 7, "c9b093", rot=(0, 1.3, 0))  # muzzle/chest
    add_cone(-0.38, 0, 0.15, 0.09, 0.42, 6, "4a3121", rot=(0, -1.35, 0))  # tail
    add_box(0.29, 0, 0.46, 0.04, 0.05, 0.04, "1e1815")  # nose


# ---------------------------------------------------------------------------
# 5 Experience Station Architectural Assemblies (local space around boathouse)
# Note: in Landmarks village(), boathouse local X = downstream, Y = across, Z = up in Blender!
# Wait: Blender Z-up -> Three.js Y-up maps (x, y, z) -> (x, z, -y) in packer.
# In village(), `bh` is riverMatrix(s-1, bank, ground) * rotY(0 or PI).
# Wait: when rotating Y in Three.js, Three.js X = downstream, Three.js Z = toward river (-Z for side>0).
# So in Blender space (which becomes (bx, bz, -by) in Three.js):
# Three.js X = Blender X; Three.js Y (up) = Blender Z; Three.js Z = -Blender Y.

def build_station_tres60():
    # Twin industrial silos + overhead pipe bridge + operations monitor house
    for j in range(3):
        x = 4.0 + j * 1.85
        h = 4.2 + j * 1.1
        add_cyl(x, 0, h * 0.5, 0.78, 0.78, h, 10, "93a8a7")
        add_cone(x, 0, h + 0.45, 0.84, 0.9, 10, "5a7275")
    # Overhead pipe bridge connecting silos to boathouse
    add_cyl(5.85, 0, 4.6, 0.18, 0.18, 4.4, 8, "c76b44", rot=(0, math.pi * 0.5, 0))
    add_box(2.0, 0, 3.3, 4.2, 0.5, 0.25, "3b4c54")
    add_box(5.8, -1.2, 0.9, 2.8, 1.4, 1.8, "6e8387")


def build_station_tecton():
    # Lattice-look tower crane + timber construction frame
    add_box(4.2, 0, 0.35, 1.8, 1.8, 0.7, "7c8084")  # concrete footing
    add_box(4.2, 0, 5.4, 0.48, 0.48, 9.6, "e4a23e")  # mast
    add_box(4.2, 0, 10.4, 0.85, 0.75, 0.75, "3a4147")  # cab
    add_box(1.5, 0, 10.6, 12.2, 0.42, 0.46, "e4a23e")  # jib
    add_box(7.2, 0, 10.4, 2.2, 0.95, 0.85, "636a70")  # counterweight
    add_cyl(-3.6, 0, 8.2, 0.05, 0.05, 4.4, 5, "31363b")  # hoist cable
    add_box(-3.6, 0, 5.8, 1.6, 0.9, 0.65, "a86d42")  # lifted timber beam
    # Small construction frame next to crane
    for px in (3.1, 5.3):
        for py in (-2.1, -0.9):
            add_box(px, py, 1.6, 0.16, 0.16, 3.2, "9e744e")
    add_box(4.2, -1.5, 3.2, 2.5, 1.5, 0.18, "7c593c")


def build_station_csiro():
    # Hydro-sensing mast + solar panel + anemometer + instrument box
    add_cyl(0, 0, 2.2, 0.14, 0.10, 4.4, 6, "cfd6da")
    add_box(0, 0, 1.4, 0.65, 0.50, 0.85, "e4ecee")
    add_box(0.45, 0, 2.6, 0.95, 0.75, 0.06, "274e78", rot=(0.45, 0, 0))  # solar panel
    add_box(0, 0, 4.45, 1.1, 0.06, 0.06, "566066")  # crossbar
    for sx in (-0.52, 0.52):
        add_cyl(sx, 0, 4.62, 0.09, 0.06, 0.24, 6, "e4a448")


def build_station_didactate():
    # Campus clock-and-bell tower + arched portico
    add_box(-4.2, 0, 3.1, 2.7, 2.7, 6.2, "e3c296")
    add_box(-4.2, 0, 6.35, 3.0, 3.0, 0.35, "7a5cc7")
    add_cone(-4.2, 0, 7.8, 2.1, 2.6, 4, "684cb0", rot=(0, 0, math.pi * 0.25))
    add_cyl(-4.2, 1.38, 4.9, 0.72, 0.72, 0.14, 14, "fff0d4", rot=(math.pi * 0.5, 0, 0))
    add_box(-4.2, 1.4, 1.1, 1.1, 0.4, 2.2, "3e2c20")


def build_station_yom():
    # Dispatch loading canopy + stylized field delivery van + route beacon
    add_box(5.4, 0, 2.55, 6.4, 3.2, 0.22, "6c4cf0")  # canopy roof
    for px in (2.5, 8.3):
        for py in (-1.3, 1.3):
            add_cyl(px, py, 1.25, 0.11, 0.11, 2.5, 6, "44505c")
    # Field sales van parked at the bay
    add_box(5.4, 0.1, 0.95, 3.6, 1.65, 1.35, "f4efe6")
    add_box(7.4, 0.1, 0.72, 1.1, 1.55, 0.9, "e2dcd2")
    add_box(7.5, 0.1, 1.02, 0.7, 1.45, 0.42, "446175")  # windshield
    for wx in (4.1, 6.9):
        for wy in (-0.82, 0.82):
            add_cyl(wx, wy, 0.34, 0.34, 0.34, 0.22, 8, "24282e", rot=(math.pi * 0.5, 0, 0))
    # Route pin marker beside canopy
    add_cyl(9.4, 0.5, 1.8, 0.08, 0.08, 3.6, 6, "3c4650")
    add_cone(9.4, 0.5, 3.9, 0.55, 0.95, 8, "ff9e52", rot=(math.pi, 0, 0))


# ---------------------------------------------------------------------------
# Story Cairn Props, Cinema & Fauna

def build_cairn_easel():
    # 2008 painter easel beside stone cairn
    add_box(-0.22, 0, 0.85, 0.06, 0.06, 1.75, "7a5436", rot=(0.14, 0.15, 0))
    add_box(0.22, 0, 0.85, 0.06, 0.06, 1.75, "7a5436", rot=(0.14, -0.15, 0))
    add_box(0, -0.35, 0.82, 0.06, 0.06, 1.65, "63422a", rot=(-0.32, 0, 0))
    add_box(0, 0.08, 1.15, 0.76, 0.05, 0.60, "f5efe3", rot=(0.14, 0, 0))
    add_box(0, 0.11, 1.16, 0.62, 0.03, 0.46, "6aa1c7", rot=(0.14, 0, 0))


def build_cairn_kiosk():
    # 2013 candy crate & striped awning
    add_box(0, 0, 0.38, 0.88, 0.56, 0.76, "996c45")
    add_box(-0.22, 0, 0.82, 0.24, 0.32, 0.18, "e66c57")
    add_box(0.18, 0, 0.82, 0.26, 0.32, 0.18, "f2c66d")
    for sx in (-0.40, 0.40):
        add_box(sx, 0, 1.15, 0.05, 0.05, 0.80, "5b412d")
    add_box(0, 0, 1.56, 1.0, 0.68, 0.08, "d95843", rot=(0.18, 0, 0))


def build_cairn_techo():
    # 2017-2024 TECHO timber frame home
    for px in (-0.42, 0.42):
        for py in (-0.34, 0.34):
            add_cyl(px, py, 0.22, 0.05, 0.05, 0.44, 6, "563c28")
    add_box(0, 0, 0.46, 0.98, 0.82, 0.08, "7c593d")
    add_box(0, 0, 0.86, 0.88, 0.74, 0.72, "b78c5e")
    add_prism_roof(0, 0, 1.22, 0.98, 0.86, 0.38, "3f7399")


def build_cinema_projector():
    # Twin-reel outdoor cinema projector on tripod
    for ang in (0, 2.09, 4.19):
        dx, dy = math.cos(ang) * 0.36, math.sin(ang) * 0.36
        add_tube([Vector((0, 0, 1.50)), Vector((dx, dy, 0.0))], [0.032, 0.022], 5, "303238")
    add_box(0, 0, 1.66, 0.68, 0.42, 0.44, "24262b")
    add_cyl(0.38, 0, 1.66, 0.10, 0.14, 0.24, 8, "767c85", rot=(0, math.pi * 0.5, 0))  # lens
    for rx in (-0.14, 0.14):
        add_cyl(rx, 0, 2.04, 0.20, 0.20, 0.06, 10, "494d57", rot=(math.pi * 0.5, 0, 0))  # reels


def build_condor():
    # Sculpted Andean condor silhouette with spread primaries & white neck ruff
    add_cyl(0, 0, 0, 0.18, 0.14, 1.15, 8, "241f2c", rot=(math.pi * 0.5, 0, 0))  # body along Y
    add_cyl(0, 0.56, 0.02, 0.15, 0.15, 0.18, 8, "f2ede2", rot=(math.pi * 0.5, 0, 0))  # white collar
    add_cone(0, 0.75, 0.02, 0.11, 0.34, 6, "3c3040", rot=(-math.pi * 0.5, 0, 0))  # head & beak
    for side in (-1, 1):
        add_box(side * 1.15, 0.06, 0.14, 2.2, 0.68, 0.05, "2b2435", rot=(0, -side * 0.12, -side * 0.15))
        add_box(side * 2.38, -0.08, 0.26, 0.72, 0.46, 0.04, "423a4e", rot=(0, -side * 0.16, -side * 0.32))
        add_box(side * 0.95, 0.12, 0.15, 1.3, 0.22, 0.06, "e7e1d4", rot=(0, -side * 0.12, -side * 0.15))  # white wing band
    add_box(0, -0.68, 0.03, 0.62, 0.46, 0.04, "241f2c")  # tail fan


def build_seagull():
    # Graceful coastal gull
    add_cyl(0, 0, 0, 0.08, 0.06, 0.65, 6, "f6f3ed", rot=(math.pi * 0.5, 0, 0))
    add_cone(0, 0.42, 0.01, 0.05, 0.22, 5, "e7a242", rot=(-math.pi * 0.5, 0, 0))
    for side in (-1, 1):
        add_box(side * 0.46, 0.02, 0.08, 0.85, 0.22, 0.03, "f2efe9", rot=(0, -side * 0.22, -side * 0.12))
        add_box(side * 0.96, -0.08, 0.10, 0.34, 0.16, 0.025, "434c59", rot=(0, side * 0.14, -side * 0.28))


BUILDERS = {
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
    "cinema_projector": build_cinema_projector,
    "condor": build_condor,
    "seagull": build_seagull,
}


def pack(name: str, builder) -> str:
    global verts, colors, faces
    verts, colors, faces = [], [], []
    builder()
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.triangulate(bm, faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    assert not mesh.validate()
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
    print(name, len(mesh.polygons), len(data))
    return base64.b64encode(data).decode("ascii")


with (root / "src/scene/propPack.ts").open("w", encoding="utf8", newline="\n") as dest:
    dest.write("// Generated by scripts/props.py in Blender 5.2.\nexport const propPack = {\n")
    for key, fn in BUILDERS.items():
        dest.write(f'  {key}: "{pack(key, fn)}",\n')
    dest.write("} as const;\nexport type PropKey = keyof typeof propPack;\n")
