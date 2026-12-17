#include "mesh_builder.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <vector>

namespace river {

namespace {

float rand_f(uint32_t& s, float a, float b) {
  s += 0x6d2b79f5u;
  uint32_t t = s;
  t = (t ^ (t >> 15)) * (t | 1u);
  t ^= t + (t ^ (t >> 7)) * (t | 61u);
  float u = static_cast<float>(t ^ (t >> 14)) / 4294967296.0f;
  return a + (b - a) * u;
}

inline Vec3 axis_xy(float angle) {
  return {std::cos(angle), std::sin(angle), 0.0f};
}

void build_conifer(MeshBuilder& mb, bool umbrella, bool detail, uint32_t bark_hex, uint32_t& r) {
  float tip = umbrella ? 9.7f : 9.35f;
  Vec3 stem[4] = {{0, 0, 0}, {0, 0, 1.0f}, {0, 0, 5.0f}, {0, 0, tip}};
  float rads[4] = {0.49f, 0.28f, 0.20f, 0.06f};
  mb.add_tube(stem, rads, 4, detail ? 8 : 5, bark_hex, detail ? 0.35f : 0.0f);

  if (umbrella) {
    struct Layer { float z; float span; int count; uint32_t col; };
    static constexpr Layer kLayers[4] = {
        {5.25f, 3.16f, 8, 0x31594cu},
        {6.90f, 2.75f, 9, 0x396650u},
        {8.23f, 2.09f, 8, 0x518052u},
        {9.13f, 1.28f, 6, 0x779852u},
    };
    for (int layer = 0; layer < 4; ++layer) {
      const auto& L = kLayers[layer];
      if (detail) {
        for (int i = 0; i < L.count; ++i) {
          float a = i * TAU_F / L.count + layer * 2.31f + rand_f(r, -0.17f, 0.17f);
          Vec3 u = axis_xy(a);
          Vec3 v = axis_xy(a + TAU_F * 0.25f);
          float length = L.span * rand_f(r, 0.83f, 1.06f);
          Vec3 b{0, 0, L.z + rand_f(r, -0.22f, 0.22f)};
          Vec3 elbow = b + u * (length * 0.69f) + Vec3{0, 0, 0.08f + layer * 0.08f};
          Vec3 end = b + u * length + Vec3{0, 0, rand_f(r, 0.74f, 1.26f)};
          Vec3 bpts[3] = {b, elbow, end};
          float brads[3] = {0.121f, 0.082f, 0.028f};
          mb.add_tube(bpts, brads, 3, 4, bark_hex);
          for (int sign : {-1, 1}) {
            Vec3 mid = lerp3(elbow, end, 0.49f) + v * (sign * 0.29f) + Vec3{0, 0, 0.15f};
            mb.add_plume(mid, a + sign * 0.52f, 0.72f, 0.43f, 0.43f, L.col, rand_f(r, 0.83f, 1.12f), 6, 0.34f, 0.36f, r);
          }
          mb.add_plume(end + Vec3{0, 0, 0.18f}, a, 0.58f, 0.44f, 0.59f, L.col, 1.12f, 6, 0.26f, 0.2f, r);
        }
      } else {
        mb.add_plume({0, 0, L.z + 0.67f}, static_cast<float>(layer), L.span, L.span, 0.92f, 0x487457u, 0.72f + layer * 0.18f, 10, 0.0f, 0.56f, r);
      }
    }
    mb.add_plume({0, 0, 9.82f}, 0.0f, 1.02f, 0.91f, 0.76f, 0x749756u, 1.1f, 8, 0.0f, 0.2f, r);
  } else {
    static constexpr uint32_t kCols[5] = {0x285448u, 0x386957u, 0x44765au, 0x5b885eu, 0x769856u};
    int layers = detail ? 9 : 5;
    for (int layer = 0; layer < layers; ++layer) {
      float t = static_cast<float>(layer) / static_cast<float>(layers - 1);
      float h = 2.4f + t * 6.17f;
      float rad = 2.41f * (1.0f - 0.74f * t);
      uint32_t col = kCols[std::min(4, static_cast<int>(t * 4.0f))];
      if (!detail) {
        mb.add_plume({0, 0, h}, static_cast<float>(layer), rad, rad, 1.85f, col, 1.0f, 8, 0.0f, 0.25f, r);
        continue;
      }
      for (int j = 0; j < 8; ++j) {
        float a = j * TAU_F / 8.0f + layer * 2.16f + rand_f(r, -0.16f, 0.16f);
        Vec3 u = axis_xy(a);
        Vec3 perp = axis_xy(a + TAU_F * 0.25f);
        float span = rad * rand_f(r, 0.76f, 1.17f);
        Vec3 b{0, 0, h + rand_f(r, -0.23f, 0.23f)};
        Vec3 p = b + u * (span * 0.55f);
        if (layer < 4) {
          Vec3 pts[2] = {b + Vec3{0, 0, 0.23f}, p};
          float rs[2] = {0.065f, 0.034f};
          mb.add_tube(pts, rs, 2, 4, bark_hex);
        }
        mb.add_plume(p, a, span * 0.65f, rad * 0.31f, 0.61f * (1.0f - 0.28f * t), col, rand_f(r, 0.8f, 1.14f), 7, -span * 0.18f, 0.44f, r);
        for (int sign : {-1, 1}) {
          Vec3 q = p + u * (span * 0.23f) + perp * (rad * 0.17f * sign) - Vec3{0, 0, 0.18f};
          mb.add_plume(q, a + sign * 0.48f, span * 0.39f, rad * 0.17f, 0.35f, col, rand_f(r, 0.81f, 1.23f), 5, -span * 0.084f, 0.55f, r);
        }
      }
    }
    mb.add_plume({0, 0, 8.91f}, 0.4f, 0.65f, 0.59f, 1.11f, 0x709457u, 1.0f, 7, 0.0f, 0.2f, r);
  }
}

void build_broad(MeshBuilder& mb, int species_id, bool detail, uint32_t bark_hex, uint32_t& r) {
  bool tall = (species_id == 3);  // poplar
  bool dark = (species_id == 4);  // peumo
  float height = tall ? 11.7f : (dark ? 5.6f : 6.5f);
  float reach = tall ? 1.13f : (dark ? 2.42f : 2.77f);
  Vec3 stem[4] = {
      {0, 0, 0},
      axis_xy(0.3f) * 0.09f + Vec3{0, 0, 1.28f},
      axis_xy(1.7f) * -0.18f + Vec3{0, 0, height * 0.53f},
      axis_xy(0.8f) * 0.16f + Vec3{0, 0, height * 0.93f},
  };
  float srad[4] = {0.43f, 0.28f, 0.17f, 0.055f};
  mb.add_tube(stem, srad, 4, detail ? 8 : 4, bark_hex, detail ? 0.40f : 0.0f);

  static constexpr uint32_t kPalPoplar[4] = {0x74953eu, 0x94ae43u, 0xaeca55u, 0xc9cf61u};
  static constexpr uint32_t kPalPeumo[4] = {0x264f43u, 0x35654cu, 0x538152u, 0x769450u};
  static constexpr uint32_t kPalLeafy[4] = {0x486740u, 0x668345u, 0x86a14fu, 0xa3b75fu};
  const uint32_t* pal = tall ? kPalPoplar : (dark ? kPalPeumo : kPalLeafy);

  int count = detail ? (tall ? 28 : 17) : 7;
  for (int i = 0; i < count; ++i) {
    float t = static_cast<float>(i) / static_cast<float>(count);
    float a = 2.39996f * i + rand_f(r, -0.28f, 0.28f);
    Vec3 u = axis_xy(a);
    Vec3 v = axis_xy(a + TAU_F * 0.25f);
    float span = reach * rand_f(r, 0.74f, 1.09f) * (1.0f - t * t * 0.62f);
    float z = (tall ? 2.68f : height * 0.51f) + t * (height - (tall ? 2.68f : height * 0.51f));
    Vec3 p = u * span + Vec3{0, 0, z + rand_f(r, -0.21f, 0.21f)};
    Vec3 origin{0, 0, std::max(1.22f, z * 0.56f)};
    Vec3 joint = lerp3(origin, p, 0.54f) + v * 0.19f - Vec3{0, 0, 0.23f};
    if (detail) {
      Vec3 bpts[3] = {origin, joint, p};
      float brads[3] = {0.125f * (1.0f - 0.45f * t), 0.078f, 0.027f};
      mb.add_tube(bpts, brads, 3, 4, bark_hex);
    }
    uint32_t col = pal[std::min(3, static_cast<int>(t * 3.8f))];
    float w = (tall ? 0.72f : 1.19f) * rand_f(r, 0.77f, 1.17f);
    float h = tall ? 1.88f : 1.08f;
    if (!detail) {
      mb.add_plume(p - u * (span * 0.35f), a, w * 1.46f, w * 1.46f, h * 1.24f, col, 1.0f, 6, 0.0f, 0.2f, r);
      continue;
    }
    mb.add_plume(p - u * 0.25f, a, w, w * 0.97f, h, col, 1.0f, 8, 0.19f, 0.39f, r);
    for (int k = 0; k < 6; ++k) {
      float ang = k * TAU_F / 6.0f + a;
      Vec3 q = p + axis_xy(ang) * (w * rand_f(r, 0.44f, 0.81f)) + Vec3{0, 0, h * rand_f(r, -0.49f, 0.54f)};
      mb.add_plume(q, ang, w * rand_f(r, 0.41f, 0.72f), w * 0.53f, h * rand_f(r, 0.43f, 0.73f), col, rand_f(r, 0.78f, 1.28f), 6, 0.12f, 0.42f, r);
      if (k % 2 == 0) {
        mb.add_plume(q + axis_xy(ang) * (w * 0.35f) + Vec3{0, 0, h * 0.23f}, ang, w * 0.44f, w * 0.35f, h * 0.35f, col, 1.22f, 5, 0.09f, 0.47f, r);
      }
    }
  }
  mb.add_plume({0, 0, height}, 0.0f, tall ? 1.0f : 1.55f, tall ? 1.0f : 1.48f, tall ? 1.52f : 1.1f, pal[3], 1.0f, 9, 0.0f, 0.2f, r);
}

void add_stone(
    MeshBuilder& mb, const Vec3& p_b, float w, float d, float h, float a,
    int n, bool detail, uint32_t hex, uint32_t& r) {
  Vec3 u = axis_xy(a);
  Vec3 v = axis_xy(a + TAU_F * 0.25f);
  std::vector<Vec2> rim(n);
  for (int k = 0; k < n; ++k) {
    rim[k].x = std::cos(TAU_F * k / n) * rand_f(r, 0.75f, 1.17f);
    rim[k].y = std::sin(TAU_F * k / n) * rand_f(r, 0.78f, 1.15f);
  }
  struct RingDef { float z; float sc; float val; };
  static constexpr RingDef kDet[4] = {{-0.64f, 0.75f, 0.52f}, {0.21f, 1.0f, 0.86f}, {0.75f, 0.72f, 1.15f}, {0.95f, 0.44f, 1.22f}};
  static constexpr RingDef kLow[3] = {{-0.58f, 0.75f, 0.63f}, {0.25f, 1.0f, 0.97f}, {0.86f, 0.55f, 1.16f}};
  const RingDef* rings = detail ? kDet : kLow;
  int rcount = detail ? 4 : 3;

  ColorRGB base_c = MeshBuilder::hex_tint(hex);
  ColorRGB moss_c = MeshBuilder::hex_tint(0x878862u);
  uint32_t prev_loop = 0;
  uint32_t bot_loop = 0;
  for (int ri = 0; ri < rcount; ++ri) {
    uint32_t loop = 0;
    for (int k = 0; k < n; ++k) {
      float rx = rim[k].x, ry = rim[k].y;
      Vec3 q = u * (w * (rx * rings[ri].sc + 0.21f * rings[ri].z)) +
               v * (d * (ry * rings[ri].sc + 0.09f * rings[ri].z)) +
               Vec3{0, 0, h * (rings[ri].z + 0.13f * rx + rand_f(r, -0.105f, 0.105f))};
      ColorRGB col = (detail && rings[ri].z > 0.5f && rx < -0.28f) ? moss_c : base_c;
      uint32_t pt = mb.add_point_b(p_b.x + q.x, p_b.y + q.y, p_b.z + q.z, col, rings[ri].val * rand_f(r, 0.86f, 1.12f));
      if (k == 0) loop = pt;
    }
    if (ri == 0) {
      bot_loop = loop;
    } else {
      for (int k = 0; k < n; ++k) {
        int prev = (k - 1 + n) % n;
        mb.add_quad(prev_loop + prev, prev_loop + k, loop + k, loop + prev);
      }
    }
    prev_loop = loop;
  }
  // Cap bottom and top with centroids
  uint32_t bc = mb.add_point_b(p_b.x, p_b.y, p_b.z + h * rings[0].z, base_c, 0.45f);
  uint32_t tc = mb.add_point_b(p_b.x, p_b.y, p_b.z + h * rings[rcount - 1].z, base_c, 1.24f);
  for (int k = 0; k < n; ++k) {
    int prev = (k - 1 + n) % n;
    mb.add_tri(bot_loop + k, bot_loop + prev, bc);
    mb.add_tri(prev_loop + prev, prev_loop + k, tc);
  }
}

void build_undergrowth(MeshBuilder& mb, int species_id, bool detail, uint32_t bark_hex, uint32_t& r) {
  if (species_id == 5) {  // rocks
    add_stone(mb, {0, 0, 0.29f}, 1.37f, 0.91f, 0.98f, 0.14f, detail ? 10 : 6, detail, 0x948c81u, r);
    if (detail) {
      for (int i = 0; i < 6; ++i) {
        float a = i * 1.11f;
        float sr = rand_f(r, 0.16f, 0.48f);
        Vec3 cp = axis_xy(a) * rand_f(r, 0.91f, 1.19f) + Vec3{0, 0, 0.39f};
        add_stone(mb, cp, sr, sr * 0.86f, sr * 0.83f, a, 6, false, (i % 2) ? 0xa79b86u : 0x686764u, r);
      }
    }
  } else if (species_id == 6) {  // shrub
    static constexpr uint32_t kShrub[4] = {0xa6af57u, 0x8fa545u, 0x698b4au, 0x476f42u};
    int n = detail ? 12 : 5;
    for (int i = 0; i < n; ++i) {
      float a = i * 2.39f;
      Vec3 u = axis_xy(a);
      Vec3 p = u * rand_f(r, 0.46f, 1.14f) + Vec3{0, 0, rand_f(r, 0.98f, 1.85f)};
      if (detail) {
        Vec3 pts[3] = {{0, 0, 0.47f}, p * 0.66f, p};
        float rads[3] = {0.069f, 0.046f, 0.015f};
        mb.add_tube(pts, rads, 3, 4, bark_hex);
      }
      mb.add_plume(p, a, 0.69f, 0.55f, 0.56f, 0x758842u, 1.0f, 7, 0.18f, 0.2f, r);
      if (detail) {
        for (int j = 0; j < 6; ++j) {
          float f = a + 1.05f * j;
          Vec3 q = p + axis_xy(f) * 0.43f + Vec3{0, 0, rand_f(r, -0.13f, 0.32f)};
          mb.add_plume(q, f, 0.35f, 0.26f, 0.27f, kShrub[j % 4], 1.0f, 5, 0.17f, 0.39f, r);
          if (j % 3 == 0) {
            mb.add_plume(q + Vec3{0, 0, 0.25f}, f, 0.088f, 0.071f, 0.077f, 0xe2b365u, 1.36f, 4, 0.0f, 0.2f, r);
          }
        }
      }
    }
  } else if (species_id == 7) {  // log
    Vec3 log_pts[4] = {{-2.0f, 0.08f, 0.68f}, {-1.0f, 0.11f, 0.88f}, {0.64f, -0.23f, 0.89f}, {1.77f, 0.12f, 0.71f}};
    float log_rad[4] = {0.14f, 0.23f, 0.16f, 0.096f};
    mb.add_tube(log_pts, log_rad, 4, detail ? 8 : 4, bark_hex, 0.25f);
    int bcount = detail ? 7 : 3;
    for (int i = 0; i < bcount; ++i) {
      Vec3 u = axis_xy((i % 2 ? 1.0f : -1.0f) * rand_f(r, 0.59f, 1.39f));
      Vec3 p{rand_f(r, -1.14f, 0.74f), -0.11f, 0.84f};
      Vec3 joint = p + u * 0.58f + Vec3{0, 0, 0.16f};
      Vec3 end = joint + u * 0.46f + Vec3{0, 0, rand_f(r, -0.2f, 0.39f)};
      Vec3 pts[3] = {p, joint, end};
      float rs[3] = {0.104f, 0.059f, 0.009f};
      mb.add_tube(pts, rs, 3, 4, bark_hex);
      if (detail) {
        Vec3 sp[2] = {joint, joint + u * 0.19f + Vec3{0, 0, 0.33f}};
        float sr[2] = {0.043f, 0.008f};
        mb.add_tube(sp, sr, 2, 4, bark_hex);
      }
    }
  } else {  // 8 = grass, 9 = rush
    bool reed = (species_id == 9);
    static constexpr uint32_t kGrass[4] = {0x87954eu, 0x728a43u, 0xbca55cu, 0xa2ac62u};
    int n = detail ? 35 : 9;
    for (int i = 0; i < n; ++i) {
      float a = i * 2.4f;
      Vec3 u = axis_xy(a);
      Vec3 v = axis_xy(a + TAU_F * 0.25f);
      Vec3 p = u * rand_f(r, 0.02f, 0.53f) + Vec3{0, 0, 0.48f};
      float h = reed ? rand_f(r, 0.74f, 2.18f) : rand_f(r, 0.46f, 1.17f);
      float w = rand_f(r, 0.027f, 0.071f);
      Vec3 m = p + u * 0.21f + Vec3{0, 0, h * 0.6f};
      Vec3 tip = p + Vec3{0, 0, h} + u * rand_f(r, 0.27f, 0.83f);
      ColorRGB col = MeshBuilder::hex_tint(kGrass[i % 4]);
      Vec3 q0 = p - v * w, q1 = p + v * w, q2 = m - v * w, q3 = m + v * w;
      uint32_t j0 = mb.add_point_b(q0.x, q0.y, q0.z, col, 0.43f);
      uint32_t j1 = mb.add_point_b(q1.x, q1.y, q1.z, col, 0.43f);
      uint32_t j2 = mb.add_point_b(q2.x, q2.y, q2.z, col, 0.91f);
      uint32_t j3 = mb.add_point_b(q3.x, q3.y, q3.z, col, 0.91f);
      uint32_t j4 = mb.add_point_b(tip.x, tip.y, tip.z, col, 1.48f);
      mb.add_quad(j0, j1, j3, j2);
      mb.add_tri(j2, j3, j4);
      if (detail && i % 5 == 0) {
        Vec3 sp[2] = {m, tip};
        float sr[2] = {0.015f, 0.012f};
        mb.add_tube(sp, sr, 2, 3, bark_hex);
        mb.add_plume(tip, a, 0.047f, 0.041f, 0.17f, reed ? 0x976137u : 0xe5cb86u, 1.0f, 4, 0.0f, 0.2f, r);
      }
    }
  }
}

}  // namespace

const MeshDesc& build_specimen(int species_id, bool detail) {
  static MeshBuilder mb;
  mb.clear();
  bool has_sprigs = detail && (species_id < 5 || species_id == 6);
  mb.record_sprigs(has_sprigs);
  uint32_t r = 524u + static_cast<uint32_t>(species_id) * 97u;
  uint32_t bark_hex = (species_id == 1) ? 0x694a39u : 0x785039u;

  if (species_id >= 5) {
    build_undergrowth(mb, species_id, detail, bark_hex, r);
  } else if (species_id == 0 || species_id == 1) {
    build_conifer(mb, species_id == 1, detail, bark_hex, r);
  } else {
    build_broad(mb, species_id, detail, bark_hex, r);
  }

  if (detail && species_id < 5) {
    for (int j = 0; j < 6; ++j) {
      Vec3 u = axis_xy(j * TAU_F / 6.0f);
      Vec3 pts[3] = {
          Vec3{0, 0, 1.41f} + u * 0.14f,
          Vec3{0, 0, 0.73f} + u * 0.41f,
          Vec3{0, 0, 0.38f} + u * 0.82f,
      };
      float rs[3] = {0.074f, 0.16f, 0.031f};
      mb.add_tube(pts, rs, 3, 4, bark_hex);
    }
  }

  float crease = (species_id == 5) ? 28.0f : 44.0f;
  float ao_min = (species_id == 5) ? 0.48f : (species_id >= 8 ? 0.68f : 0.56f);
  // Raytrace crevices on rocks (5) and trunks/logs (7); trees already have multi-layered plume shading.
  bool bake_ao = detail && (species_id == 5 || species_id == 7);
  return mb.finalize(true, crease, bake_ao, ao_min, 1.04f, 0.0f, has_sprigs ? 2 : 0);
}

}  // namespace river
