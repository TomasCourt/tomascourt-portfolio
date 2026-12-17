#include "mesh_builder.hpp"

#include <algorithm>
#include <cmath>

namespace river {

namespace {

inline float srgb_to_linear(float c) {
  return (c < 0.04045f) ? c * 0.0773993808f : std::pow(c * 0.9478672986f + 0.0521327014f, 2.4f);
}

inline uint32_t hash_key(int32_t x, int32_t y, int32_t z) {
  uint32_t hx = static_cast<uint32_t>(x) * 73856093u;
  uint32_t hy = static_cast<uint32_t>(y) * 19349663u;
  uint32_t hz = static_cast<uint32_t>(z) * 83492791u;
  return hx ^ hy ^ hz;
}

struct CornerRef {
  uint32_t tri_idx;
  uint32_t corner;  // 0, 1, 2
};

/// Reorder indexed triangles for post-transform GPU vertex cache locality (sliding FIFO window).
void optimize_vertex_cache(std::vector<uint32_t>& indices, uint32_t vert_count) {
  const uint32_t tri_count = static_cast<uint32_t>(indices.size() / 3);
  if (tri_count < 64 || vert_count == 0) return;

  // Build vertex -> adjacent triangles CSR
  std::vector<uint32_t> deg(vert_count, 0);
  for (uint32_t idx : indices) deg[idx]++;
  std::vector<uint32_t> off(vert_count + 1, 0);
  for (uint32_t v = 0; v < vert_count; ++v) off[v + 1] = off[v] + deg[v];
  std::vector<uint32_t> adj(indices.size());
  std::vector<uint32_t> cur = off;
  for (uint32_t t = 0; t < tri_count; ++t) {
    for (int k = 0; k < 3; ++k) {
      uint32_t v = indices[t * 3 + k];
      adj[cur[v]++] = t;
    }
  }

  std::vector<uint8_t> emitted(tri_count, 0);
  std::vector<int32_t> cache_ts(vert_count, -1000);
  std::vector<uint32_t> out;
  out.reserve(indices.size());

  int32_t step = 0;
  uint32_t cursor = 0;
  uint32_t current_tri = 0;

  while (out.size() < indices.size()) {
    while (current_tri < tri_count && emitted[current_tri]) ++current_tri;
    if (current_tri >= tri_count) break;

    uint32_t best = current_tri;
    while (best != UINT32_MAX) {
      emitted[best] = 1;
      for (int k = 0; k < 3; ++k) {
        uint32_t v = indices[best * 3 + k];
        out.push_back(v);
        cache_ts[v] = step++;
      }

      // Score neighbor triangles sharing cached vertices (FIFO size 24)
      uint32_t next_best = UINT32_MAX;
      int best_score = -1;
      for (int k = 0; k < 3; ++k) {
        uint32_t v = indices[best * 3 + k];
        for (uint32_t j = off[v]; j < off[v + 1]; ++j) {
          uint32_t cand = adj[j];
          if (emitted[cand]) continue;
          int score = 0;
          for (int c = 0; c < 3; ++c) {
            uint32_t cv = indices[cand * 3 + c];
            int age = step - cache_ts[cv];
            if (age <= 24) score += (25 - age);
          }
          if (score > best_score) {
            best_score = score;
            next_best = cand;
          }
        }
      }
      best = next_best;
    }
    ++cursor;
  }
  if (out.size() == indices.size()) indices.swap(out);
}

}  // namespace

void MeshBuilder::clear() {
  raw_pos_.clear();
  raw_col_.clear();
  raw_tris_.clear();
  out_pos_.clear();
  out_norm_.clear();
  out_col_.clear();
  out_idx_.clear();
  idx_pos_.clear();
  idx_norm_.clear();
  idx_col_.clear();
  windows.clear();
  sprigs.clear();
  record_sprigs_ = false;
}

ColorRGB MeshBuilder::hex_tint(uint32_t rgb_hex, float shade) {
  float r = static_cast<float>((rgb_hex >> 16) & 0xffu) / 255.0f;
  float g = static_cast<float>((rgb_hex >> 8) & 0xffu) / 255.0f;
  float b = static_cast<float>(rgb_hex & 0xffu) / 255.0f;
  return {
      std::min(1.6f, srgb_to_linear(r) * shade),
      std::min(1.6f, srgb_to_linear(g) * shade),
      std::min(1.6f, srgb_to_linear(b) * shade),
  };
}

uint32_t MeshBuilder::add_point(const Vec3& three_pos, const ColorRGB& c, float shade) {
  raw_pos_.push_back(three_pos);
  raw_col_.push_back({
      std::clamp(c.r * shade, 0.0f, 1.6f),
      std::clamp(c.g * shade, 0.0f, 1.6f),
      std::clamp(c.b * shade, 0.0f, 1.6f),
  });
  return static_cast<uint32_t>(raw_pos_.size() - 1);
}

uint32_t MeshBuilder::add_point_b(float bx, float by, float bz, const ColorRGB& c, float shade) {
  return add_point(b2t(bx, by, bz), c, shade);
}

void MeshBuilder::add_tri(uint32_t a, uint32_t b, uint32_t c) {
  raw_tris_.push_back({a, b, c});
}

void MeshBuilder::add_quad(uint32_t a, uint32_t b, uint32_t c, uint32_t d) {
  raw_tris_.push_back({a, b, c});
  raw_tris_.push_back({a, c, d});
}

float MeshBuilder::rand_u(uint32_t& s, float a, float b) {
  s += 0x6d2b79f5u;
  uint32_t t = s;
  t = (t ^ (t >> 15)) * (t | 1u);
  t ^= t + (t ^ (t >> 7)) * (t | 61u);
  float u = static_cast<float>(t ^ (t >> 14)) / 4294967296.0f;
  return a + (b - a) * u;
}

void MeshBuilder::add_box(
    float cx, float cy, float cz,
    float sx, float sy, float sz,
    uint32_t rgb_hex,
    Vec3 rot_xyz,
    float shade_top,
    float shade_bot) {
  Mat4 rot = Mat4::euler_xyz(rot_xyz.x, rot_xyz.y, rot_xyz.z);
  float hx = sx * 0.5f, hy = sy * 0.5f, hz = sz * 0.5f;
  static constexpr float kCorners[8][3] = {
      {-1, -1, -1}, {1, -1, -1}, {1, 1, -1}, {-1, 1, -1},
      {-1, -1, 1},  {1, -1, 1},  {1, 1, 1},  {-1, 1, 1},
  };
  ColorRGB base = hex_tint(rgb_hex);
  uint32_t idx[8];
  for (int i = 0; i < 8; ++i) {
    Vec3 local{kCorners[i][0] * hx, kCorners[i][1] * hy, kCorners[i][2] * hz};
    Vec3 r = rot.transform_point(local);
    float sh = kCorners[i][2] > 0.0f ? shade_top : shade_bot;
    idx[i] = add_point_b(cx + r.x, cy + r.y, cz + r.z, base, sh);
  }
  add_quad(idx[0], idx[3], idx[2], idx[1]);
  add_quad(idx[4], idx[5], idx[6], idx[7]);
  add_quad(idx[0], idx[1], idx[5], idx[4]);
  add_quad(idx[1], idx[2], idx[6], idx[5]);
  add_quad(idx[2], idx[3], idx[7], idx[6]);
  add_quad(idx[3], idx[0], idx[4], idx[7]);
}

void MeshBuilder::add_cyl(
    float cx, float cy, float cz,
    float r_bot, float r_top, float height,
    int segs, uint32_t rgb_hex,
    Vec3 rot_xyz,
    bool cap_top, bool cap_bot) {
  Mat4 rot = Mat4::euler_xyz(rot_xyz.x, rot_xyz.y, rot_xyz.z);
  ColorRGB base = hex_tint(rgb_hex);
  float hz = height * 0.5f;
  uint32_t bot_start = static_cast<uint32_t>(raw_pos_.size());
  for (int k = 0; k < segs; ++k) {
    float a = TAU_F * k / static_cast<float>(segs);
    Vec3 p = rot.transform_point({std::cos(a) * r_bot, std::sin(a) * r_bot, -hz});
    add_point_b(cx + p.x, cy + p.y, cz + p.z, base, 0.78f + 0.12f * std::sin(static_cast<float>(k)));
  }
  uint32_t top_start = static_cast<uint32_t>(raw_pos_.size());
  for (int k = 0; k < segs; ++k) {
    float a = TAU_F * k / static_cast<float>(segs);
    Vec3 p = rot.transform_point({std::cos(a) * r_top, std::sin(a) * r_top, hz});
    add_point_b(cx + p.x, cy + p.y, cz + p.z, base, 1.04f + 0.06f * std::cos(static_cast<float>(k)));
  }
  for (int k = 0; k < segs; ++k) {
    int prev = (k - 1 + segs) % segs;
    add_quad(bot_start + prev, bot_start + k, top_start + k, top_start + prev);
  }
  if (cap_bot && r_bot > 0.001f) {
    Vec3 c = rot.transform_point({0.0f, 0.0f, -hz});
    uint32_t center = add_point_b(cx + c.x, cy + c.y, cz + c.z, base, 0.74f);
    for (int k = 0; k < segs; ++k) {
      int prev = (k - 1 + segs) % segs;
      add_tri(bot_start + k, bot_start + prev, center);
    }
  }
  if (cap_top && r_top > 0.001f) {
    Vec3 c = rot.transform_point({0.0f, 0.0f, hz});
    uint32_t center = add_point_b(cx + c.x, cy + c.y, cz + c.z, base, 1.08f);
    for (int k = 0; k < segs; ++k) {
      int prev = (k - 1 + segs) % segs;
      add_tri(top_start + prev, top_start + k, center);
    }
  }
}

void MeshBuilder::add_cone(
    float cx, float cy, float cz,
    float r, float height, int segs,
    uint32_t rgb_hex,
    Vec3 rot_xyz) {
  Mat4 rot = Mat4::euler_xyz(rot_xyz.x, rot_xyz.y, rot_xyz.z);
  ColorRGB base = hex_tint(rgb_hex);
  float hz = height * 0.5f;
  uint32_t ring = static_cast<uint32_t>(raw_pos_.size());
  for (int k = 0; k < segs; ++k) {
    float a = TAU_F * k / static_cast<float>(segs);
    Vec3 p = rot.transform_point({std::cos(a) * r, std::sin(a) * r, -hz});
    add_point_b(cx + p.x, cy + p.y, cz + p.z, base, 0.84f);
  }
  Vec3 ap = rot.transform_point({0.0f, 0.0f, hz});
  uint32_t apex = add_point_b(cx + ap.x, cy + ap.y, cz + ap.z, base, 1.14f);
  Vec3 bc = rot.transform_point({0.0f, 0.0f, -hz});
  uint32_t bcenter = add_point_b(cx + bc.x, cy + bc.y, cz + bc.z, base, 0.74f);
  for (int k = 0; k < segs; ++k) {
    int prev = (k - 1 + segs) % segs;
    add_tri(ring + prev, ring + k, apex);
    add_tri(ring + k, ring + prev, bcenter);
  }
}

void MeshBuilder::add_tube(
    const Vec3* pts_b, const float* radii, int count,
    int segs, uint32_t rgb_hex, float flute_amp) {
  if (count < 2) return;
  ColorRGB base = hex_tint(rgb_hex);
  Vec3 u{1.0f, 0.0f, 0.0f};
  uint32_t prev_ring = 0;
  uint32_t first_ring = 0;
  for (int i = 0; i < count; ++i) {
    Vec3 p0 = pts_b[std::max(0, i - 1)];
    Vec3 p1 = pts_b[std::min(count - 1, i + 1)];
    Vec3 t = (p1 - p0).normalized();
    u = (i == 0) ? t.orthogonal() : (u - t * u.dot(t)).normalized();
    Vec3 v = t.cross(u);
    uint32_t ring = static_cast<uint32_t>(raw_pos_.size());
    float prog = static_cast<float>(i) / static_cast<float>(count);
    for (int k = 0; k < segs; ++k) {
      float a = TAU_F * k / static_cast<float>(segs);
      float rad = radii[i] * (1.0f + flute_amp * (k % 2 == 0 ? 0.12f : -0.08f) * (1.0f - prog));
      Vec3 q = pts_b[i] + (u * std::cos(a) + v * std::sin(a)) * rad;
      float sh = 0.74f + 0.30f * (k % 2) + 0.16f * prog;
      add_point_b(q.x, q.y, q.z, base, sh);
    }
    if (i == 0) {
      first_ring = ring;
    } else {
      for (int k = 0; k < segs; ++k) {
        int prev = (k - 1 + segs) % segs;
        add_quad(prev_ring + prev, prev_ring + k, ring + k, ring + prev);
      }
    }
    prev_ring = ring;
  }
  uint32_t c0 = add_point_b(pts_b[0].x, pts_b[0].y, pts_b[0].z, base, 0.72f);
  uint32_t c1 = add_point_b(pts_b[count - 1].x, pts_b[count - 1].y, pts_b[count - 1].z, base, 1.05f);
  for (int k = 0; k < segs; ++k) {
    int prev = (k - 1 + segs) % segs;
    add_tri(first_ring + k, first_ring + prev, c0);
    add_tri(prev_ring + prev, prev_ring + k, c1);
  }
}

void MeshBuilder::add_gable_roof(
    float cx, float cy, float cz,
    float length, float width, float height,
    uint32_t roof_hex, uint32_t gable_hex,
    float overhang_x, float overhang_y,
    uint32_t ridge_hex) {
  float lx = length * 0.5f;
  float wy = width * 0.5f;
  float ox = lx + overhang_x;
  float oy = wy + overhang_y;
  float slope_ang = std::atan2(height, oy);
  float slope_len = std::hypot(oy, height);
  float thick = 0.15f;

  // Solid gable end walls filling the triangular attics
  ColorRGB col_g = hex_tint(gable_hex);
  for (int sx : {-1, 1}) {
    float gx = cx + sx * lx;
    uint32_t v0 = add_point_b(gx, cy - wy, cz, col_g, 0.86f);
    uint32_t v1 = add_point_b(gx, cy + wy, cz, col_g, 0.86f);
    uint32_t v2 = add_point_b(gx, cy, cz + height, col_g, 1.05f);
    if (sx > 0) add_tri(v0, v1, v2);
    else add_tri(v0, v2, v1);
  }

  float drop = std::tan(slope_ang) * overhang_y;
  float mid_z = cz + (height - drop) * 0.5f + 0.05f;
  for (int sy : {-1, 1}) {
    add_box(cx, cy + sy * oy * 0.5f, mid_z,
            ox * 2.0f, slope_len + 0.14f, thick,
            roof_hex, {-sy * slope_ang, 0.0f, 0.0f}, 1.12f, 0.68f);
  }
  add_box(cx, cy, cz + height + 0.06f, ox * 2.0f + 0.10f, 0.20f, 0.20f, ridge_hex);
  for (float px : {-lx + 0.15f, 0.0f, lx - 0.15f}) {
    add_box(cx + px, cy, cz + 0.02f, 0.12f, oy * 1.94f, 0.12f, ridge_hex);
  }
}

void MeshBuilder::add_recessed_window(
    float bx, float by, float bz,
    float w, float h,
    FaceAxis axis,
    uint32_t frame_hex,
    uint32_t backing_hex) {
  if (axis == FaceAxis::PosY || axis == FaceAxis::NegY) {
    float sy = (axis == FaceAxis::PosY) ? 1.0f : -1.0f;
    float wy = by + sy * 0.045f;
    // Recessed dark backing behind glass + deep jamb/lintel/sill + mullion
    add_box(bx, by + sy * 0.015f, bz, w + 0.02f, 0.04f, h + 0.02f, backing_hex, {0, 0, 0}, 0.7f, 0.6f);
    add_box(bx, wy, bz + h * 0.5f + 0.05f, w + 0.22f, 0.14f, 0.10f, frame_hex);
    add_box(bx, wy + sy * 0.025f, bz - h * 0.5f - 0.05f, w + 0.28f, 0.18f, 0.10f, frame_hex);
    add_box(bx - w * 0.5f - 0.05f, wy, bz, 0.10f, 0.13f, h + 0.06f, frame_hex);
    add_box(bx + w * 0.5f + 0.05f, wy, bz, 0.10f, 0.13f, h + 0.06f, frame_hex);
    add_box(bx, wy + sy * 0.012f, bz, 0.055f, 0.09f, h, frame_hex);
    float rot_y = sy > 0.0f ? PI_F : 0.0f;
    windows.push_back(bx);
    windows.push_back(bz);
    windows.push_back(-(by + sy * 0.04f));
    windows.push_back(w);
    windows.push_back(h);
    windows.push_back(rot_y);
  } else {
    float sx = (axis == FaceAxis::PosX) ? 1.0f : -1.0f;
    float wx = bx + sx * 0.045f;
    add_box(bx + sx * 0.015f, by, bz, 0.04f, w + 0.02f, h + 0.02f, backing_hex, {0, 0, 0}, 0.7f, 0.6f);
    add_box(wx, by, bz + h * 0.5f + 0.05f, 0.14f, w + 0.22f, 0.10f, frame_hex);
    add_box(wx + sx * 0.025f, by, bz - h * 0.5f - 0.05f, 0.18f, w + 0.28f, 0.10f, frame_hex);
    add_box(wx, by - w * 0.5f - 0.05f, bz, 0.13f, 0.10f, h + 0.06f, frame_hex);
    add_box(wx, by + w * 0.5f + 0.05f, bz, 0.13f, 0.10f, h + 0.06f, frame_hex);
    add_box(wx + sx * 0.012f, by, bz, 0.09f, 0.055f, h, frame_hex);
    float rot_y = sx > 0.0f ? PI_F * 0.5f : -PI_F * 0.5f;
    windows.push_back(bx + sx * 0.04f);
    windows.push_back(bz);
    windows.push_back(-by);
    windows.push_back(w);
    windows.push_back(h);
    windows.push_back(rot_y);
  }
}

void MeshBuilder::add_door(
    float bx, float by, float bz,
    float w, float h, float sy,
    uint32_t door_hex, uint32_t frame_hex) {
  float wy = by + sy * 0.045f;
  add_box(bx, wy, bz + h * 0.5f, w, 0.09f, h, door_hex);
  add_box(bx - w * 0.5f - 0.05f, wy, bz + h * 0.5f, 0.09f, 0.13f, h + 0.06f, frame_hex);
  add_box(bx + w * 0.5f + 0.05f, wy, bz + h * 0.5f, 0.09f, 0.13f, h + 0.06f, frame_hex);
  add_box(bx, wy, bz + h + 0.05f, w + 0.22f, 0.14f, 0.11f, frame_hex);
  add_box(bx, by + sy * 0.34f, bz - 0.05f, w + 0.48f, 0.58f, 0.14f, 0x8b847au);
}

void MeshBuilder::add_plume(
    const Vec3& p_b, float angle, float w, float d, float h,
    uint32_t rgb_hex, float light, int n, float tilt, float rag,
    uint32_t& rng_state) {
  Vec3 u{std::cos(angle), std::sin(angle), 0.0f};
  Vec3 v{std::cos(angle + TAU_F * 0.25f), std::sin(angle + TAU_F * 0.25f), 0.0f};
  if (record_sprigs_ && w > 0.25f) {
    Vec3 tp = b2t(p_b.x, p_b.y, p_b.z);
    sprigs.push_back(tp.x);
    sprigs.push_back(tp.y);
    sprigs.push_back(tp.z);
    sprigs.push_back(angle);
    sprigs.push_back(w);
    sprigs.push_back(d);
    sprigs.push_back(h);
  }
  ColorRGB col = hex_tint(rgb_hex, light);
  Vec3 top_p = p_b + Vec3{0, 0, h} + u * (w * 0.12f);
  Vec3 bot_p = p_b - Vec3{0, 0, h * 0.72f} - u * (w * 0.18f);
  uint32_t top = add_point_b(top_p.x, top_p.y, top_p.z, col, 1.26f);
  uint32_t base = add_point_b(bot_p.x, bot_p.y, bot_p.z, col, 0.44f);
  uint32_t ring0 = static_cast<uint32_t>(raw_pos_.size());
  for (int k = 0; k < n; ++k) {
    float a = TAU_F * (static_cast<float>(k) + rand_u(rng_state, -0.11f, 0.11f)) / static_cast<float>(n);
    float x = std::cos(a) * rand_u(rng_state, 0.81f, 1.14f);
    float y = std::sin(a) * rand_u(rng_state, 0.83f, 1.19f);
    Vec3 q = p_b + u * (w * x) + v * (d * y) + Vec3{0, 0, x * tilt + h * rand_u(rng_state, -rag, rag)};
    add_point_b(q.x, q.y, q.z, col, rand_u(rng_state, 0.69f, 1.08f));
  }
  for (int k = 0; k < n; ++k) {
    int prev = (k - 1 + n) % n;
    add_tri(top, ring0 + prev, ring0 + k);
    add_tri(base, ring0 + k, ring0 + prev);
  }
}

const MeshDesc& MeshBuilder::finalize(
    bool indexed,
    float crease_deg,
    bool bake_ao,
    float ao_min,
    float ao_max,
    float ground_y,
    int aux_mode) {
  const uint32_t tri_count = static_cast<uint32_t>(raw_tris_.size());
  const uint32_t corner_count = tri_count * 3;
  out_pos_.resize(corner_count * 3);
  out_norm_.resize(corner_count * 3);
  out_col_.resize(corner_count * 3);
  out_idx_.clear();

  // Compute flat face normals and build non-indexed triangle soup
  std::vector<Vec3> face_norms(tri_count);
  auto next_pow2 = [](uint32_t v) {
    uint32_t p = 64;
    while (p < v) p <<= 1;
    return p;
  };
  const uint32_t mask = next_pow2(corner_count * 2u) - 1u;
  std::vector<int32_t> head(mask + 1u, -1);
  std::vector<int32_t> next(corner_count, -1);

  for (uint32_t t = 0; t < tri_count; ++t) {
    const Tri& tr = raw_tris_[t];
    const Vec3& a = raw_pos_[tr.a];
    const Vec3& b = raw_pos_[tr.b];
    const Vec3& c = raw_pos_[tr.c];
    Vec3 fn = (b - a).cross(c - a).normalized();
    face_norms[t] = fn;

    uint32_t idx3[3] = {tr.a, tr.b, tr.c};
    for (uint32_t k = 0; k < 3; ++k) {
      const Vec3& p = raw_pos_[idx3[k]];
      const ColorRGB& col = raw_col_[idx3[k]];
      uint32_t ci = t * 3 + k;
      out_pos_[ci * 3 + 0] = p.x;
      out_pos_[ci * 3 + 1] = p.y;
      out_pos_[ci * 3 + 2] = p.z;
      out_col_[ci * 3 + 0] = col.r;
      out_col_[ci * 3 + 1] = col.g;
      out_col_[ci * 3 + 2] = col.b;
      int32_t qx = static_cast<int32_t>(std::llround(p.x * 2000.0f));
      int32_t qy = static_cast<int32_t>(std::llround(p.y * 2000.0f));
      int32_t qz = static_cast<int32_t>(std::llround(p.z * 2000.0f));
      uint32_t slot = hash_key(qx, qy, qz) & mask;
      next[ci] = head[slot];
      head[slot] = static_cast<int32_t>(ci);
    }
  }

  // Crease-angle normal averaging (sharp architectural edges, smooth cylinders/trunks/organic meshes)
  const float cos_thresh = std::cos(crease_deg * PI_F / 180.0f);
  for (uint32_t t = 0; t < tri_count; ++t) {
    const Tri& tr = raw_tris_[t];
    uint32_t idx3[3] = {tr.a, tr.b, tr.c};
    const Vec3& fn = face_norms[t];
    for (uint32_t k = 0; k < 3; ++k) {
      const Vec3& p = raw_pos_[idx3[k]];
      int32_t qx = static_cast<int32_t>(std::llround(p.x * 2000.0f));
      int32_t qy = static_cast<int32_t>(std::llround(p.y * 2000.0f));
      int32_t qz = static_cast<int32_t>(std::llround(p.z * 2000.0f));
      uint32_t slot = hash_key(qx, qy, qz) & mask;
      Vec3 accum = fn;
      for (int32_t c_other = head[slot]; c_other >= 0; c_other = next[c_other]) {
        uint32_t ot = static_cast<uint32_t>(c_other) / 3u;
        if (ot == t) continue;
        Vec3 other_p{out_pos_[c_other * 3 + 0], out_pos_[c_other * 3 + 1], out_pos_[c_other * 3 + 2]};
        if ((other_p - p).len_sq() > 1e-6f) continue;
        const Vec3& on = face_norms[ot];
        if (fn.dot(on) >= cos_thresh) accum += on;
      }
      Vec3 nn = accum.normalized();
      uint32_t ci = t * 3 + k;
      out_norm_[ci * 3 + 0] = nn.x;
      out_norm_[ci * 3 + 1] = nn.y;
      out_norm_[ci * 3 + 2] = nn.z;
    }
  }

  // Fast CPU hemisphere & ground contact AO bake
  if (bake_ao && tri_count > 0) {
    ao_baker_.bake(out_pos_, out_norm_, out_col_, 1.55f, ao_min, ao_max, ground_y);
  }

  if (indexed) {
    idx_pos_.clear();
    idx_norm_.clear();
    idx_col_.clear();
    out_idx_.resize(corner_count);

    std::fill(head.begin(), head.end(), -1);
    std::vector<int32_t> v_next(corner_count, -1);

    for (uint32_t ci = 0; ci < corner_count; ++ci) {
      float px = out_pos_[ci * 3 + 0], py = out_pos_[ci * 3 + 1], pz = out_pos_[ci * 3 + 2];
      float nx = out_norm_[ci * 3 + 0], ny = out_norm_[ci * 3 + 1], nz = out_norm_[ci * 3 + 2];
      float cr = out_col_[ci * 3 + 0], cg = out_col_[ci * 3 + 1], cb = out_col_[ci * 3 + 2];
      uint32_t h1 = hash_key(
          static_cast<int32_t>(std::llround(px * 2000.0f)),
          static_cast<int32_t>(std::llround(py * 2000.0f)),
          static_cast<int32_t>(std::llround(pz * 2000.0f)));
      uint32_t h2 = hash_key(
          static_cast<int32_t>(std::llround(nx * 50.0f)),
          static_cast<int32_t>(std::llround(ny * 50.0f)),
          static_cast<int32_t>(std::llround(nz * 50.0f)));
      uint32_t slot = (h1 ^ (h2 * 16777619u)) & mask;

      uint32_t found = UINT32_MAX;
      for (int32_t cand = head[slot]; cand >= 0; cand = v_next[cand]) {
        uint32_t vid = static_cast<uint32_t>(cand);
        float dx = idx_pos_[vid * 3 + 0] - px;
        float dy = idx_pos_[vid * 3 + 1] - py;
        float dz = idx_pos_[vid * 3 + 2] - pz;
        float dn = (idx_norm_[vid * 3 + 0] - nx) * (idx_norm_[vid * 3 + 0] - nx) +
                   (idx_norm_[vid * 3 + 1] - ny) * (idx_norm_[vid * 3 + 1] - ny) +
                   (idx_norm_[vid * 3 + 2] - nz) * (idx_norm_[vid * 3 + 2] - nz);
        float dc = std::fabs(idx_col_[vid * 3 + 0] - cr) +
                   std::fabs(idx_col_[vid * 3 + 1] - cg) +
                   std::fabs(idx_col_[vid * 3 + 2] - cb);
        if (dx * dx + dy * dy + dz * dz < 1e-7f && dn < 1e-3f && dc < 0.02f) {
          found = vid;
          break;
        }
      }
      if (found == UINT32_MAX) {
        found = static_cast<uint32_t>(idx_pos_.size() / 3);
        idx_pos_.push_back(px);
        idx_pos_.push_back(py);
        idx_pos_.push_back(pz);
        idx_norm_.push_back(nx);
        idx_norm_.push_back(ny);
        idx_norm_.push_back(nz);
        idx_col_.push_back(cr);
        idx_col_.push_back(cg);
        idx_col_.push_back(cb);
        v_next[found] = head[slot];
        head[slot] = static_cast<int32_t>(found);
      }
      out_idx_[ci] = found;
    }

    uint32_t vcount = static_cast<uint32_t>(idx_pos_.size() / 3);
    optimize_vertex_cache(out_idx_, vcount);

    desc_.positions = idx_pos_.data();
    desc_.normals = idx_norm_.data();
    desc_.colors = idx_col_.data();
    desc_.indices = out_idx_.data();
    desc_.vert_count = vcount;
    desc_.idx_count = corner_count;
  } else {
    desc_.positions = out_pos_.data();
    desc_.normals = out_norm_.data();
    desc_.colors = out_col_.data();
    desc_.indices = nullptr;
    desc_.vert_count = corner_count;
    desc_.idx_count = 0;
  }

  if (aux_mode == 1) {
    desc_.aux_floats = windows.empty() ? nullptr : windows.data();
    desc_.aux_count = static_cast<uint32_t>(windows.size() / 6);
  } else if (aux_mode == 2) {
    desc_.aux_floats = sprigs.empty() ? nullptr : sprigs.data();
    desc_.aux_count = static_cast<uint32_t>(sprigs.size() / 7);
  } else {
    desc_.aux_floats = nullptr;
    desc_.aux_count = 0;
  }
  return desc_;
}

}  // namespace river
