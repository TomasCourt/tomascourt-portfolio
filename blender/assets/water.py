"""The ripples of the river and the sea, from Blender's ocean simulation.

    blender --background --python blender/assets/water.py

Writes public/media/river-water.webp, a tile that repeats without seams: red and green are the slope
towards +x and +z of three.js, blue is the height. The wind blows one way, so the crests line up
across it; sums of sines turned at three angles, which this replaces, drew a net on the surface.
"""

import math
from pathlib import Path

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
SIZE = 256  # samples per side
METRES = 40.0


def simulate(choppiness, seed):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.mesh.primitive_plane_add(size=1)
    obj = bpy.context.object
    sea = obj.modifiers.new("sea", "OCEAN")
    sea.geometry_mode = "GENERATE"
    sea.repeat_x = sea.repeat_y = 1
    sea.resolution = sea.viewport_resolution = SIZE // 16
    sea.spatial_size = int(METRES)
    sea.size = 1.0
    sea.depth = 200
    sea.random_seed = seed
    sea.wind_velocity = 5.2
    sea.wave_scale = 1.0
    sea.wave_scale_min = 0.04
    sea.wave_alignment = 0.55
    sea.wave_direction = math.radians(84)
    sea.damping = 0.35
    sea.choppiness = choppiness
    sea.time = 3.0
    mesh = obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    co = np.empty(len(mesh.vertices) * 3)
    mesh.vertices.foreach_get("co", co)
    side = round(math.sqrt(len(mesh.vertices)))
    return co.reshape(side, side, 3)[:SIZE, :SIZE]


def sample(field, u, v):
    """Bilinear and periodic."""
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    a, b = u - i, v - j
    at = lambda p, q: field[p % SIZE, q % SIZE]
    return at(i, j) * (1 - a) * (1 - b) + at(i + 1, j) * a * (1 - b) + at(i, j + 1) * (1 - a) * b + at(i + 1, j + 1) * a * b


flat, wavy = simulate(0.0, 11), simulate(0.9, 11)
cell = METRES / SIZE
du, dv = (wavy[..., 0] - flat[..., 0]) / cell, (wavy[..., 1] - flat[..., 1]) / cell
rows, columns = np.meshgrid(np.arange(SIZE, dtype=float), np.arange(SIZE, dtype=float), indexing="ij")
step_u = flat[1, 0, :2] - flat[0, 0, :2]
if abs(step_u[0]) < abs(step_u[1]):  # rows run along y
    du, dv = dv, du
u, v = rows.copy(), columns.copy()
for _ in range(12):  # which point of the calm surface ended up here
    u, v = rows - sample(du, u, v), columns - sample(dv, u, v)
height = sample(wavy[..., 2], u, v)
if abs(step_u[0]) >= abs(step_u[1]):  # x across, y down
    height = height.T
height -= height.mean()
# Fourier derivatives are periodic, so the slopes tile as well as the heights do. The longest waves
# would show the repetition, and the shortest would only alias.
k = np.fft.fftfreq(SIZE, d=1 / SIZE)
kx, ky = np.meshgrid(k, k)
size = np.hypot(kx, ky)
wave = np.fft.fft2(height) * (1 - np.exp(-((size / 3.6) ** 4))) * np.exp(-((size / 46) ** 2.4))
wave *= np.maximum(size, 1) ** 0.42  # more of the small ones, as gusts make on a river
height = np.real(np.fft.ifft2(wave))
sx = np.real(np.fft.ifft2(1j * kx * wave))
sy = np.real(np.fft.ifft2(1j * ky * wave))
spread = math.sqrt((sx**2 + sy**2).mean() / 2)
channel = lambda f, s: np.clip(0.5 + f / (6.4 * s), 0, 1)
# Blender's y is three's -z, and rows of an image go down
pixels = np.dstack([channel(sx, spread), channel(-sy, spread), channel(height, height.std())])
image = bpy.data.images.new("water", SIZE, SIZE, float_buffer=False, is_data=True)
image.pixels.foreach_set(np.dstack([pixels, np.ones((SIZE, SIZE))]).astype("f4").ravel())  # bottom row first
out = ROOT / "public/media/river-water.webp"
image.filepath_raw, image.file_format = str(out), "WEBP"
image.save(quality=100)  # no loss: a slope is not a colour
print("river-water.webp", out.stat().st_size, "bytes; slope x/z ratio", round(float(sx.std() / sy.std()), 2))
