"""Build web-optimized Quixel Megascans PBR atlases and pack Cycles foliage/silhouette sheets.

Subcommands (default: build terrain, craft, and scan PBR atlases):
  python scripts/build_pbr_atlases.py                # terrain + craft + scans + bark_diffuse.png
  python scripts/build_pbr_atlases.py --leaves       # pack .cache/bake-tmp/leaf_*.png -> river-leaves.webp
  python scripts/build_pbr_atlases.py --silhouettes  # pack .cache/bake-tmp/sil_*.png  -> river-silhouettes.webp
"""
import io
import json
import struct
import sys
import zipfile
from pathlib import Path
from PIL import Image, ImageChops, ImageFilter, ImageOps, ImageStat

ROOT = Path(__file__).resolve().parents[1]
FAB = ROOT / "media-src/fab"
TMP = ROOT / ".cache/bake-tmp"
OUT = ROOT / "public/media"
TMP.mkdir(parents=True, exist_ok=True)
OUT.mkdir(parents=True, exist_ok=True)
TILE = 512
SCAN_TILE = 512


def dilate_rgb(im: Image.Image, passes: int = 16, thresh: int = 96, fill_mean: bool = False) -> Image.Image:
    import numpy as np
    arr = np.asarray(im.convert("RGBA"), dtype=np.float32)
    rgb = arr[..., :3].copy()
    alpha = arr[..., 3]
    valid = alpha > float(thresh)
    mean_rgb = rgb[valid].mean(axis=0) if valid.any() else np.array([48.0, 74.0, 38.0], dtype=np.float32)
    h, w = valid.shape
    for _ in range(passes):
        if valid.all():
            break
        acc_rgb = np.zeros_like(rgb)
        acc_cnt = np.zeros((h, w), dtype=np.float32)
        for dy in (-1, 0, 1):
            y0_s, y1_s = max(0, -dy), h - max(0, dy)
            y0_d, y1_d = max(0, dy), h - max(0, -dy)
            for dx in (-1, 0, 1):
                if dx == 0 and dy == 0:
                    continue
                x0_s, x1_s = max(0, -dx), w - max(0, dx)
                x0_d, x1_d = max(0, dx), w - max(0, -dx)
                m = valid[y0_s:y1_s, x0_s:x1_s]
                acc_rgb[y0_d:y1_d, x0_d:x1_d] += rgb[y0_s:y1_s, x0_s:x1_s] * m[..., None]
                acc_cnt[y0_d:y1_d, x0_d:x1_d] += m
        fill = (~valid) & (acc_cnt > 0)
        if not fill.any():
            break
        rgb[fill] = acc_rgb[fill] / acc_cnt[fill, None]
        valid = valid | fill
    if fill_mean and (~valid).any():
        rgb[~valid] = mean_rgb
    out = np.dstack([np.clip(np.round(rgb), 0, 255), alpha]).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def load_ue_zip_surface(zip_name: str, is_foliage: bool = False, tile_u: int = 1, tile_v: int = 1, target_sz: int = TILE):
    with zipfile.ZipFile(FAB / zip_name) as z:
        names = z.namelist()
        if is_foliage:
            b_name = [n for n in names if n.endswith("_1K_B-O.png")][0]
            base = Image.open(io.BytesIO(z.read(b_name))).convert("RGBA")
            o_name = [n for n in names if n.endswith("_1K_ORT.jpg")][0]
            orm = Image.open(io.BytesIO(z.read(o_name))).convert("RGB")
            base = dilate_rgb(base, passes=12, thresh=64, fill_mean=True)
        else:
            b_name = [n for n in names if n.endswith("_1K_B.jpg")][0]
            base = Image.open(io.BytesIO(z.read(b_name))).convert("RGBA")
            o_name = [n for n in names if n.endswith("_1K_ORM.jpg")][0]
            orm = Image.open(io.BytesIO(z.read(o_name))).convert("RGB")
        n_name = [n for n in names if n.endswith("_1K_N.jpg")][0]
        norm = Image.open(io.BytesIO(z.read(n_name))).convert("RGB")

    # Unreal DirectX (-Y) normals -> OpenGL (+Y) normals
    nr, ng, nb = norm.split()
    norm = Image.merge("RGB", (nr, ImageOps.invert(ng), nb))
    ao, rough, _ = orm.split()

    rgb = base.convert("RGB")
    alpha = base.getchannel("A")
    ao_soft = ao.point(lambda v: int(255 * (0.80 + 0.20 * (v / 255.0))))
    rgb = ImageChops.multiply(rgb, Image.merge("RGB", (ao_soft, ao_soft, ao_soft)))

    if tile_u > 1 or tile_v > 1:
        w, h = rgb.size
        c_rgb = Image.new("RGB", (w * tile_u, h * tile_v))
        c_a = Image.new("L", (w * tile_u, h * tile_v))
        c_n = Image.new("RGB", (w * tile_u, h * tile_v))
        c_r = Image.new("L", (w * tile_u, h * tile_v))
        for ty in range(tile_v):
            for tx in range(tile_u):
                c_rgb.paste(rgb, (tx * w, ty * h))
                c_a.paste(alpha, (tx * w, ty * h))
                c_n.paste(norm, (tx * w, ty * h))
                c_r.paste(rough, (tx * w, ty * h))
        rgb, alpha, norm, rough = c_rgb, c_a, c_n, c_r

    sz = (target_sz, target_sz)
    rgb = rgb.resize(sz, Image.Resampling.LANCZOS)
    alpha = alpha.resize(sz, Image.Resampling.BILINEAR)
    norm = norm.resize(sz, Image.Resampling.BILINEAR)
    rough = rough.resize(sz, Image.Resampling.BILINEAR)
    return Image.merge("RGBA", (*rgb.split(), alpha)), norm, rough, ao.resize(sz, Image.Resampling.BILINEAR)


def load_glb_tex(glb_name: str, target_sz: int = SCAN_TILE):
    raw = (FAB / glb_name).read_bytes()
    c0_len = struct.unpack("<I", raw[12:16])[0]
    g = json.loads(raw[20 : 20 + c0_len].decode("utf8"))
    bin_off = 20 + c0_len + 8

    def img(i):
        bv = g["bufferViews"][g["images"][i]["bufferView"]]
        off = bin_off + bv.get("byteOffset", 0)
        return Image.open(io.BytesIO(raw[off : off + bv["byteLength"]]))

    mat = g["materials"][0]
    base = img(mat["pbrMetallicRoughness"]["baseColorTexture"]["index"]).convert("RGBA").resize((target_sz, target_sz), Image.Resampling.LANCZOS)
    mr = img(mat["pbrMetallicRoughness"]["metallicRoughnessTexture"]["index"]).convert("RGB").resize((target_sz, target_sz), Image.Resampling.BILINEAR)
    norm = img(mat["normalTexture"]["index"]).convert("RGB").resize((target_sz, target_sz), Image.Resampling.BILINEAR)
    _, rough, _ = mr.split()
    return base, norm, rough


def prep_albedo_rgba(rgba: Image.Image, target_luma: float, gain_cap: float = 2.2) -> Image.Image:
    rgb = rgba.convert("RGB")
    alpha = rgba.getchannel("A")
    mask = alpha.point(lambda a: 255 if a > 64 else 0)
    r_m, g_m, b_m = ImageStat.Stat(rgb, mask=mask).mean
    luma = 0.2126 * r_m + 0.7152 * g_m + 0.0722 * b_m
    scale = min(gain_cap, max(0.65, target_luma / max(12.0, luma)))
    lut = [min(255, int(round(pow(i / 255.0, 0.91 if scale > 1.25 else 1.0) * 255.0 * scale))) for i in range(256)]
    return Image.merge("RGBA", (*rgb.point(lut * 3).split(), alpha))


def make_pbr_pack(norm: Image.Image, rough: Image.Image) -> Image.Image:
    nx, ny, _ = norm.split()
    return Image.merge("RGB", (nx, ny, rough))


def assemble_quads(quads: dict[str, tuple[Image.Image, Image.Image]], base_path: Path, pbr_path: Path, jpeg: bool = False):
    coords = {"TL": (0, 0), "TR": (TILE, 0), "BL": (0, TILE), "BR": (TILE, TILE)}
    albedo = Image.new("RGB", (TILE * 2, TILE * 2))
    pbr = Image.new("RGB", (TILE * 2, TILE * 2))
    for key, (im_a, im_p) in quads.items():
        albedo.paste(im_a.convert("RGB"), coords[key])
        pbr.paste(im_p, coords[key])
    if jpeg:
        albedo.save(base_path, "JPEG", quality=84, optimize=True, progressive=True)
    else:
        albedo.save(base_path, "WEBP", quality=82, method=6)
    pbr.save(pbr_path, "WEBP", quality=82, method=6)
    print(f"[pbr] Saved {base_path.name} ({base_path.stat().st_size} B) & {pbr_path.name} ({pbr_path.stat().st_size} B)")


def build_surface_atlases():
    gravel_b, gravel_n, gravel_r, _ = load_ue_zip_surface("mat_gravel_low.zip")
    loam_b, loam_n, loam_r, _ = load_ue_zip_surface("mat_loam_low.zip")
    grass_b, grass_n, grass_r, _ = load_ue_zip_surface("mat_grass_low.zip")
    cliff_b, cliff_n, cliff_r, _ = load_ue_zip_surface("mat_cliff_low.zip")
    assemble_quads(
        {
            "BL": (prep_albedo_rgba(gravel_b, 118.0), make_pbr_pack(gravel_n, gravel_r)),
            "BR": (prep_albedo_rgba(loam_b, 108.0), make_pbr_pack(loam_n, loam_r)),
            "TL": (prep_albedo_rgba(grass_b, 108.0, gain_cap=2.4), make_pbr_pack(grass_n, grass_r)),
            "TR": (prep_albedo_rgba(cliff_b, 112.0), make_pbr_pack(cliff_n, cliff_r)),
        },
        OUT / "river-ground.jpg",
        OUT / "river-ground-pbr.webp",
        jpeg=True,
    )

    stone_b, stone_n, stone_r, _ = load_ue_zip_surface("mat_stone_wall_low.zip")
    plaster_b, plaster_n, plaster_r, _ = load_ue_zip_surface("mat_plaster_low.zip")
    roof_b, roof_n, roof_r, _ = load_ue_zip_surface("mat_roof_tiles_low.zip", tile_v=2)
    wood_b, wood_n, wood_r, _ = load_ue_zip_surface("mat_wood_planks_low.zip")
    assemble_quads(
        {
            "BL": (prep_albedo_rgba(stone_b, 134.0), make_pbr_pack(stone_n, stone_r)),
            "BR": (prep_albedo_rgba(plaster_b, 146.0), make_pbr_pack(plaster_n, plaster_r)),
            "TL": (prep_albedo_rgba(roof_b, 132.0), make_pbr_pack(roof_n, roof_r)),
            "TR": (prep_albedo_rgba(wood_b, 136.0), make_pbr_pack(wood_n, wood_r)),
        },
        OUT / "river-craft.webp",
        OUT / "river-craft-pbr.webp",
        jpeg=False,
    )


def build_scan_atlases():
    slots = {
        "mossy_rock": (0, 1),
        "boxwood":    (1, 1),
        "river_log":  (2, 1),
        "grass":      (3, 1),
        "cliff":      (0, 0),
        "boulder":    (1, 0),
        "bark":       (2, 0),
        "granite":    (3, 0),
    }
    tiles = {
        "mossy_rock": load_glb_tex("mossy_cluster_low.glb"),
        "boxwood":    load_ue_zip_surface("boxwood_low.zip", is_foliage=True, target_sz=SCAN_TILE)[:3],
        "river_log":  load_ue_zip_surface("river_log_low.zip", is_foliage=False, target_sz=SCAN_TILE)[:3],
        "grass":      load_ue_zip_surface("grass_clumps_low.zip", is_foliage=True, target_sz=SCAN_TILE)[:3],
        "cliff":      load_glb_tex("sharp_cliff_low.glb"),
        "boulder":    load_glb_tex("beach_boulder_low.glb"),
        "bark":       load_ue_zip_surface("mat_bark_low.zip", is_foliage=False, tile_u=2, target_sz=SCAN_TILE)[:3],
        "granite":    load_glb_tex("granite_rock_low.glb"),
    }
    targets = {
        "mossy_rock": 110.0,
        "boxwood":     96.0,
        "river_log":  102.0,
        "grass":      102.0,
        "cliff":      104.0,
        "boulder":    112.0,
        "bark":        58.0,
        "granite":    116.0,
    }
    alb = Image.new("RGBA", (SCAN_TILE * 4, SCAN_TILE * 2), (0, 0, 0, 255))
    pbr = Image.new("RGB", (SCAN_TILE * 4, SCAN_TILE * 2), (128, 128, 220))
    for name, (b, n, r) in tiles.items():
        col, pil_row = slots[name]
        b = prep_albedo_rgba(b, targets[name], gain_cap=1.9)
        xy = (col * SCAN_TILE, pil_row * SCAN_TILE)
        alb.paste(b, xy)
        pbr.paste(make_pbr_pack(n, r), xy)
        if name == "bark":
            b.convert("RGB").save(TMP / "bark_diffuse.png")

    alb_path = OUT / "river-scans.webp"
    pbr_path = OUT / "river-scans-pbr.webp"
    alb.save(alb_path, "WEBP", quality=82, alpha_quality=90, method=6)
    pbr.save(pbr_path, "WEBP", quality=82, method=6)
    print(f"[scans] Saved {alb_path.name} ({alb_path.stat().st_size} B) & {pbr_path.name} ({pbr_path.stat().st_size} B)")


def pack_quads(prefix: str, out_path: Path, quads: list[tuple[str, tuple[int, int]]]):
    import numpy as np
    atlas = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    is_leaf = prefix == "leaf"
    for name, xy in quads:
        tile = Image.open(TMP / f"{prefix}_{name}.png").convert("RGBA").resize((512, 512), Image.Resampling.LANCZOS)
        # Fully dilate valid leaf RGB outward and mean-fill remaining alpha=0 pixels so mipmaps NEVER bleed black
        tile = dilate_rgb(tile, passes=18, thresh=104, fill_mean=True)
        r, g, b, a = tile.split()
        if is_leaf:
            # Gently thicken 1-2px pine/araucaria needles in alpha only (zero RGB brightening) for mipmap fullness
            a_max = a.filter(ImageFilter.MaxFilter(3))
            a_arr = np.asarray(a, dtype=np.float32)
            am_arr = np.asarray(a_max, dtype=np.float32)
            a_boost = np.maximum(a_arr, am_arr * 0.68)
            a_boost = np.power(np.clip(a_boost / 255.0, 0.0, 1.0), 0.68) * 255.0
            a = Image.fromarray(np.clip(np.round(a_boost), 0, 255).astype(np.uint8), "L")
        else:
            a = a.point(lambda v: min(255, int(round(pow(v / 255.0, 0.72) * 255.0))))
        tile = Image.merge("RGBA", (r, g, b, a))
        atlas.paste(tile, xy)
    atlas.save(out_path, "WEBP", quality=86, alpha_quality=92, method=6)
    print(f"[pack] Saved {out_path.name} ({out_path.stat().st_size} B)")


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "--all"
    if mode in ("--all", "--surfaces"):
        build_surface_atlases()
    if mode in ("--all", "--scans"):
        build_scan_atlases()
    if mode == "--leaves":
        pack_quads("leaf", OUT / "river-leaves.webp", [
            ("pines", (0, 0)), ("araucaria", (512, 0)), ("poplar", (0, 512)), ("leafy", (512, 512)),
        ])
    elif mode == "--silhouettes":
        pack_quads("sil", OUT / "river-silhouettes.webp", [
            ("pines", (0, 0)), ("araucaria", (512, 0)), ("poplar", (0, 512)), ("leafy", (512, 512)),
        ])
