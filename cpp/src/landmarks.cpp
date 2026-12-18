#include "mesh_builder.hpp"

#include <algorithm>
#include <cmath>
#include <cstdint>

namespace river {

namespace {

float rng_next(uint32_t& s) {
  s += 0x6d2b79f5u;
  uint32_t t = s;
  t = (t ^ (t >> 15)) * (t | 1u);
  t ^= t + (t ^ (t >> 7)) * (t | 61u);
  return static_cast<float>(t ^ (t >> 14)) / 4294967296.0f;
}

float rng_range(uint32_t& s, float a, float b) {
  return a + (b - a) * rng_next(s);
}

/// Crisp dark-cedar gable bargeboards (fascia trim) + collar tie breaking flat box silhouettes.
void add_bargeboards(MeshBuilder& mb, float cx, float cy, float cz, float len, float wid, float roof_h, float ox, float oy, uint32_t hex = 0x3b281bu) {
  float half_x = len * 0.5f + ox - 0.03f;
  float half_y = wid * 0.5f + oy;
  float ang = std::atan2(roof_h, half_y);
  float slen = std::hypot(half_y, roof_h) + 0.16f;
  float drop = std::tan(ang) * oy;
  float mid_z = cz + (roof_h - drop) * 0.5f + 0.02f;
  for (float sx : {-1.0f, 1.0f}) {
    for (float sy : {-1.0f, 1.0f}) {
      mb.add_box(cx + sx * half_x, cy + sy * half_y * 0.5f, mid_z, 0.09f, slen, 0.22f, hex, {-sy * ang, 0.0f, 0.0f});
    }
    // Horizontal gable collar tie beam
    mb.add_box(cx + sx * (len * 0.5f + 0.06f), cy, cz + roof_h * 0.34f, 0.10f, wid * 0.72f, 0.11f, hex);
  }
}

/// Wooden louvered shutters flanking front/side windows for Chilean lakeside charm.
void add_window_shutters(MeshBuilder& mb, float bx, float by, float bz, float w, float h, uint32_t hex = 0x36484au) {
  float sw = std::max(0.24f, w * 0.32f);
  for (float sx : {-1.0f, 1.0f}) {
    mb.add_box(bx + sx * (w * 0.5f + sw * 0.5f + 0.05f), by + 0.055f, bz, sw, 0.05f, h + 0.04f, hex);
  }
}

/// Wooden sawhorse pair + cross-stacked cedar lumber pile for construction yard storytelling.
void add_sawhorse(MeshBuilder& mb, float cx, float cy, float cz, float yaw = 0.0f) {
  mb.add_box(cx, cy, cz + 0.68f, 1.15f, 0.12f, 0.11f, 0x7d5532u, {0.0f, 0.0f, yaw});
  for (float lx : {-0.44f, 0.44f}) {
    float dx = lx * std::cos(yaw), dy = lx * std::sin(yaw);
    for (float sy : {-1.0f, 1.0f}) {
      mb.add_box(cx + dx, cy + dy + sy * 0.18f, cz + 0.34f, 0.07f, 0.07f, 0.74f, 0x5c3e26u, {sy * 0.28f, 0.0f, yaw});
    }
  }
}

/// Timber courtyard planter box filled with lush emerald foliage.
void add_planter(MeshBuilder& mb, float cx, float cy, float cz, float sx, float sy) {
  mb.add_box(cx, cy, cz + 0.24f, sx, sy, 0.44f, 0x583c26u);
  mb.add_box(cx, cy, cz + 0.47f, sx + 0.06f, sy + 0.06f, 0.06f, 0x3f2a1au);
  mb.add_box(cx, cy, cz + 0.52f, sx - 0.12f, sy - 0.12f, 0.16f, 0x2e4d29u);
  mb.add_box(cx - sx * 0.18f, cy, cz + 0.62f, sx * 0.36f, sy * 0.58f, 0.18f, 0x3a6131u);
}

// ---------------------------------------------------------------------------
// 3 Parametric Chilean Vernacular Houses (seed & ground_slope aware)

void build_house_valley(MeshBuilder& mb, uint32_t seed, float slope) {
  uint32_t r = 1001u ^ (seed * 2654435761u);
  float w = 5.4f * rng_range(r, 0.92f, 1.08f);
  float d = 4.2f * rng_range(r, 0.92f, 1.06f);
  float h = 2.75f * rng_range(r, 0.95f, 1.06f);
  float roof_h = 1.75f * rng_range(r, 0.90f, 1.12f);

  // Adaptive sloped stone masonry plinth extending downwards into sloping terraces
  float plinth_extra = std::clamp(slope, 0.0f, 0.85f) * 1.45f;
  float plinth_h = 0.48f + plinth_extra;
  mb.add_box(0, 0, 0.48f - plinth_h * 0.5f, w + 0.36f, d + 0.36f, plinth_h, 0x777168u);
  mb.add_box(0, 0, 0.48f - 0.02f, w + 0.42f, d + 0.42f, 0.09f, 0x8a8379u);
  // Corner stone quoins anchoring plinth
  for (float sx : {-1.0f, 1.0f}) {
    for (float sy : {-1.0f, 1.0f}) {
      mb.add_box(sx * (w * 0.5f + 0.14f), sy * (d * 0.5f + 0.14f), 0.48f - plinth_h * 0.42f, 0.32f, 0.32f, plinth_h * 0.95f, 0x645e57u);
    }
  }

  static constexpr uint32_t kStucco[3] = {0xe5dac7u, 0xdfd2bcu, 0xd8cab2u};
  static constexpr uint32_t kRoofs[3] = {0x353b42u, 0x6b3d2eu, 0x453b35u};
  uint32_t wall_hex = kStucco[seed % 3];
  uint32_t roof_hex = kRoofs[(seed / 3) % 3];

  mb.add_box(0, 0, 0.48f + h * 0.5f, w, d, h, wall_hex);
  for (float px : {-w * 0.5f, w * 0.5f}) {
    for (float py : {-d * 0.5f, d * 0.5f}) {
      mb.add_box(px, py, 0.48f + h * 0.5f, 0.20f, 0.20f, h, 0x4e3523u);
    }
  }
  mb.add_gable_roof(0, 0, 0.48f + h, w, d, roof_h, roof_hex, 0xd8cbb4u, 0.60f, 0.66f, 0x3b2a1cu);
  add_bargeboards(mb, 0, 0, 0.48f + h, w, d, roof_h, 0.60f, 0.66f, 0x3b281bu);
  // Exposed eave rafter tails under front and back overhangs
  for (int rx = -2; rx <= 2; ++rx) {
    float ex = static_cast<float>(rx) * (w * 0.22f);
    mb.add_box(ex, d * 0.5f + 0.36f, 0.48f + h - 0.06f, 0.11f, 0.76f, 0.11f, 0x46301fu, {-0.45f, 0, 0});
    mb.add_box(ex, -d * 0.5f - 0.36f, 0.48f + h - 0.06f, 0.11f, 0.76f, 0.11f, 0x46301fu, {0.45f, 0, 0});
  }

  // Front covered Chilean corredor (+Y = river side) with knee braces & porch steps
  mb.add_box(0, d * 0.5f + 0.85f, 0.18f - plinth_extra * 0.3f, w + 0.22f, 1.72f, 0.36f + plinth_extra * 0.6f, 0x6b4e34u);
  mb.add_box(0, d * 0.5f + 1.88f, 0.08f, 1.45f, 0.48f, 0.18f, 0x706a61u);
  uint32_t porch_roof = (roof_hex == 0x353b42u) ? 0x2f353bu : (roof_hex == 0x6b3d2eu) ? 0x623729u : 0x3d342eu;
  mb.add_box(0, d * 0.5f + 0.88f, 2.38f, w + 0.78f, 1.92f, 0.13f, porch_roof, {-0.22f, 0.0f, 0.0f});
  int posts = (seed % 2 == 0) ? 4 : 3;
  for (int i = 0; i < posts; ++i) {
    float px = -w * 0.45f + (w * 0.90f) * (static_cast<float>(i) / static_cast<float>(posts - 1));
    mb.add_cyl(px, d * 0.5f + 1.56f, 1.28f, 0.09f, 0.095f, 2.04f, 8, 0x4e3523u);
    mb.add_box(px + (px < 0 ? 0.16f : -0.16f), d * 0.5f + 1.56f, 2.02f, 0.34f, 0.09f, 0.09f, 0x3f2b1cu, {0, px < 0 ? -0.78f : 0.78f, 0});
  }
  float rail_side = (seed % 2 == 0) ? 1.0f : -1.0f;
  mb.add_box(rail_side * w * 0.22f, d * 0.5f + 1.56f, 0.82f, w * 0.52f, 0.08f, 0.08f, 0x4e3523u);

  // Stone masonry chimney mirrored per seed with slate crown
  float ch_x = (seed % 2 == 0) ? -w * 0.28f : w * 0.28f;
  mb.add_box(ch_x, -d * 0.22f, 0.48f + h + roof_h * 0.78f, 0.56f, 0.56f, 1.65f, 0x5d5851u);
  mb.add_box(ch_x, -d * 0.22f, 0.48f + h + roof_h * 0.78f + 0.85f, 0.70f, 0.70f, 0.13f, 0x45413cu);
  mb.add_box(ch_x, -d * 0.22f, 0.48f + h + roof_h * 0.78f + 0.98f, 0.34f, 0.34f, 0.16f, 0x353b42u);

  // Door & recessed windows (flipped layout on odd seeds)
  float door_x = (seed % 2 == 0) ? -w * 0.24f : w * 0.22f;
  float win_x = -door_x;
  mb.add_door(door_x, d * 0.5f, 0.48f, 0.92f, 1.85f, 1.0f);
  mb.add_recessed_window(win_x, d * 0.5f, 1.75f, 0.95f, 0.95f, MeshBuilder::FaceAxis::PosY);
  add_window_shutters(mb, win_x, d * 0.5f, 1.75f, 0.95f, 0.95f, (seed % 2 == 0) ? 0x344649u : 0x57382au);
  mb.add_recessed_window(0.0f, -d * 0.5f, 1.75f, 1.05f, 0.90f, MeshBuilder::FaceAxis::NegY);
  mb.add_recessed_window(w * 0.5f, 0.0f, 1.75f, 0.85f, 0.85f, MeshBuilder::FaceAxis::PosX);
  mb.add_recessed_window(-w * 0.5f, 0.0f, 1.75f, 0.80f, 0.80f, MeshBuilder::FaceAxis::NegX);

  // Seeded yard planter or barrel
  if (seed % 3 == 0) {
    mb.add_box(w * 0.5f + 0.42f, d * 0.22f, 0.35f, 0.55f, 1.35f, 0.45f, 0x6e4e34u);
    mb.add_box(w * 0.5f + 0.42f, d * 0.22f, 0.60f, 0.44f, 1.22f, 0.12f, 0x4f7539u);
  } else {
    mb.add_cyl(-w * 0.5f - 0.38f, d * 0.26f, 0.42f, 0.24f, 0.26f, 0.68f, 8, 0x694a30u);
  }
}

void build_house_cabin(MeshBuilder& mb, uint32_t seed, float slope) {
  uint32_t r = 2002u ^ (seed * 2654435761u);
  float w = 4.8f * rng_range(r, 0.93f, 1.08f);
  float d = 3.9f * rng_range(r, 0.93f, 1.06f);
  float h = 2.55f * rng_range(r, 0.94f, 1.07f);
  float roof_h = 2.15f * rng_range(r, 0.92f, 1.12f);

  float plinth_extra = std::clamp(slope, 0.0f, 0.85f) * 1.45f;
  float plinth_h = 0.40f + plinth_extra;
  mb.add_box(0, 0, 0.40f - plinth_h * 0.5f, w + 0.30f, d + 0.30f, plinth_h, 0x6e6963u);
  mb.add_box(0, 0, 0.39f, w + 0.36f, d + 0.36f, 0.08f, 0x827c74u);
  for (float sx : {-1.0f, 1.0f}) {
    for (float sy : {-1.0f, 1.0f}) {
      mb.add_box(sx * (w * 0.5f + 0.12f), sy * (d * 0.5f + 0.12f), 0.40f - plinth_h * 0.42f, 0.28f, 0.28f, plinth_h * 0.94f, 0x5c5751u);
    }
  }

  uint32_t timber = (seed % 2 == 0) ? 0x8e623cu : 0x7c5433u;
  uint32_t shingle = (seed % 3 == 0) ? 0x343a40u : (seed % 3 == 1 ? 0x47362cu : 0x5c392cu);
  mb.add_box(0, 0, 0.40f + h * 0.5f, w, d, h, timber);
  for (float px : {-w * 0.5f, w * 0.5f}) {
    for (float py : {-d * 0.5f, d * 0.5f}) {
      mb.add_box(px, py, 0.40f + h * 0.5f, 0.18f, 0.18f, h, 0x3e2a1cu);
    }
  }
  mb.add_gable_roof(0, 0, 0.40f + h, w, d, roof_h, shingle, 0x7d5634u, 0.56f, 0.62f, 0x38271au);
  add_bargeboards(mb, 0, 0, 0.40f + h, w, d, roof_h, 0.56f, 0.62f, 0x342317u);
  for (int rx = -2; rx <= 2; ++rx) {
    float ex = static_cast<float>(rx) * (w * 0.22f);
    mb.add_box(ex, d * 0.5f + 0.32f, 0.40f + h - 0.05f, 0.10f, 0.70f, 0.10f, 0x422d1eu, {-0.52f, 0, 0});
    mb.add_box(ex, -d * 0.5f - 0.32f, 0.40f + h - 0.05f, 0.10f, 0.70f, 0.10f, 0x422d1eu, {0.52f, 0, 0});
  }

  // Dormer (lucarna) offset left/right by seed
  float dmx = (seed % 2 == 0) ? 0.32f : -0.45f;
  mb.add_box(dmx, d * 0.24f, 0.40f + h + roof_h * 0.40f, 1.35f, 1.2f, 0.95f, timber);
  mb.add_gable_roof(dmx, d * 0.24f, 0.40f + h + roof_h * 0.40f + 0.47f, 1.35f, 1.2f, 0.55f, shingle, 0x7d5634u, 0.20f, 0.24f, 0x38271au);
  mb.add_recessed_window(dmx, d * 0.24f + 0.60f, 0.40f + h + roof_h * 0.41f, 0.62f, 0.58f, MeshBuilder::FaceAxis::PosY);

  // Framed porch canopy, timber posts, knee braces & steps
  mb.add_box(-0.9f, d * 0.5f + 0.65f, 0.16f - plinth_extra * 0.25f, 2.15f, 1.40f, 0.32f + plinth_extra * 0.5f, 0x5c4028u);
  mb.add_box(-0.9f, d * 0.5f + 0.65f, 2.28f, 2.35f, 1.48f, 0.11f, shingle, {-0.26f, 0.0f, 0.0f});
  for (float px : {-1.84f, 0.04f}) {
    mb.add_cyl(px, d * 0.5f + 1.22f, 1.22f, 0.08f, 0.085f, 1.92f, 8, 0x422d1eu);
    mb.add_box(px + (px < -0.9f ? 0.14f : -0.14f), d * 0.5f + 1.22f, 1.96f, 0.28f, 0.08f, 0.08f, 0x3a2719u, {0, px < -0.9f ? -0.78f : 0.78f, 0});
  }
  mb.add_door(-0.9f, d * 0.5f, 0.40f, 0.86f, 1.78f, 1.0f);
  mb.add_recessed_window(1.15f, d * 0.5f, 1.55f, 0.90f, 0.85f, MeshBuilder::FaceAxis::PosY);
  mb.add_recessed_window(-w * 0.5f, 0.0f, 1.55f, 0.78f, 0.78f, MeshBuilder::FaceAxis::NegX);
  mb.add_recessed_window(0.0f, -d * 0.5f, 1.55f, 0.92f, 0.82f, MeshBuilder::FaceAxis::NegY);

  // Firewood shelter on side + stone chimney cap
  float shed_side = (seed % 2 == 0) ? 1.0f : -1.0f;
  mb.add_box(shed_side * (w * 0.5f + 0.42f), -0.2f, 0.85f, 0.82f, 1.8f, 0.08f, shingle, {0.0f, shed_side * 0.32f, 0.0f});
  mb.add_box(shed_side * (w * 0.5f + 0.36f), -0.2f, 0.40f, 0.62f, 1.4f, 0.48f, 0x7c5636u);
  mb.add_box(-shed_side * 1.45f, -0.5f, 0.40f + h + roof_h * 0.74f, 0.48f, 0.48f, 1.55f, 0x635e59u);
  mb.add_box(-shed_side * 1.45f, -0.5f, 0.40f + h + roof_h * 0.74f + 0.80f, 0.60f, 0.60f, 0.12f, 0x524e4au);
}

void build_house_cottage(MeshBuilder& mb, uint32_t seed, float slope) {
  uint32_t r = 3003u ^ (seed * 2654435761u);
  float w = 4.6f * rng_range(r, 0.94f, 1.08f);
  float d = 4.0f * rng_range(r, 0.94f, 1.06f);
  float plinth_extra = std::clamp(slope, 0.0f, 0.85f) * 1.45f;
  float plinth_h = 0.44f + plinth_extra;

  mb.add_box(0, 0, 0.44f - plinth_h * 0.5f, w + 0.30f, d + 0.30f, plinth_h, 0x746e66u);
  mb.add_box(0, 0, 0.43f, w + 0.36f, d + 0.36f, 0.08f, 0x878177u);
  for (float sx : {-1.0f, 1.0f}) {
    for (float sy : {-1.0f, 1.0f}) {
      mb.add_box(sx * (w * 0.5f + 0.12f), sy * (d * 0.5f + 0.12f), 0.44f - plinth_h * 0.42f, 0.28f, 0.28f, plinth_h * 0.94f, 0x625d56u);
    }
  }
  mb.add_box(0, 0, 0.44f + 1.25f, w, d, 2.50f, 0xe3d7c4u);
  for (float px : {-w * 0.5f, w * 0.5f}) {
    for (float py : {-d * 0.5f, d * 0.5f}) {
      mb.add_box(px, py, 0.44f + 1.25f, 0.18f, 0.18f, 2.50f, 0x473120u);
      mb.add_box(px * 0.97f, py * 0.97f, 0.44f + 3.25f, 0.16f, 0.16f, 1.30f, 0x473120u);
    }
  }
  mb.add_box(0, 0, 0.44f + 2.55f, w + 0.22f, d + 0.22f, 0.16f, 0x473120u);
  mb.add_box(0, 0, 0.44f + 3.25f, w - 0.10f, d - 0.10f, 1.30f, 0x895f3au);
  uint32_t roof_hex = (seed % 2 == 0) ? 0x693c2du : 0x353d45u;
  mb.add_gable_roof(0, 0, 0.44f + 3.90f, w - 0.10f, d - 0.10f, 1.65f, roof_hex, 0x7b5535u, 0.56f, 0.60f, 0x38271au);
  add_bargeboards(mb, 0, 0, 0.44f + 3.90f, w - 0.10f, d - 0.10f, 1.65f, 0.56f, 0.60f, 0x38271au);
  for (int rx = -2; rx <= 2; ++rx) {
    float ex = static_cast<float>(rx) * (w * 0.21f);
    mb.add_box(ex, d * 0.5f + 0.30f, 0.44f + 3.85f, 0.10f, 0.66f, 0.10f, 0x452e1eu, {-0.48f, 0, 0});
    mb.add_box(ex, -d * 0.5f - 0.30f, 0.44f + 3.85f, 0.10f, 0.66f, 0.10f, 0x452e1eu, {0.48f, 0, 0});
  }

  // River-facing upper balcony with timber knee braces
  mb.add_box(0, d * 0.5f + 0.52f, 0.44f + 2.52f, 2.6f, 1.04f, 0.14f, 0x5c3e27u);
  for (float bx : {-1.1f, 1.1f}) {
    mb.add_box(bx, d * 0.5f + 0.42f, 0.44f + 2.15f, 0.10f, 0.72f, 0.10f, 0x473120u, {0.68f, 0, 0});
  }
  for (float px : {-1.2f, 0.0f, 1.2f}) {
    mb.add_box(px, d * 0.5f + 0.98f, 0.44f + 2.98f, 0.09f, 0.09f, 0.85f, 0x473120u);
  }
  mb.add_box(0, d * 0.5f + 0.98f, 0.44f + 3.38f, 2.62f, 0.10f, 0.09f, 0x473120u);

  float dx = (seed % 2 == 0) ? -0.95f : 0.95f;
  mb.add_door(dx, d * 0.5f, 0.44f, 0.88f, 1.82f, 1.0f);
  mb.add_recessed_window(-dx, d * 0.5f, 1.65f, 0.92f, 0.90f, MeshBuilder::FaceAxis::PosY);
  add_window_shutters(mb, -dx, d * 0.5f, 1.65f, 0.92f, 0.90f, 0x344649u);
  mb.add_recessed_window(0.0f, d * 0.5f - 0.05f, 0.44f + 3.28f, 0.88f, 0.78f, MeshBuilder::FaceAxis::PosY);
  mb.add_recessed_window(w * 0.5f, 0.0f, 1.65f, 0.82f, 0.82f, MeshBuilder::FaceAxis::PosX);
  mb.add_recessed_window(-w * 0.5f, 0.0f, 1.65f, 0.82f, 0.82f, MeshBuilder::FaceAxis::NegX);
  mb.add_box(1.3f, -0.7f, 0.44f + 3.9f + 1.1f, 0.50f, 0.50f, 1.5f, 0x5b554eu);
  mb.add_box(1.3f, -0.7f, 0.44f + 3.9f + 1.88f, 0.62f, 0.62f, 0.12f, 0x3f3c38u);
}

// ---------------------------------------------------------------------------
// 5 Hero Experience Stations

void build_station_tres60(MeshBuilder& mb) {
  mb.add_box(-1.6f, 0, 0.24f, 6.4f, 4.8f, 0.48f, 0x6e6961u);
  mb.add_box(-1.6f, 0, 0.47f, 6.48f, 4.88f, 0.08f, 0x827d75u);
  for (float sx : {-4.75f, 1.55f}) {
    for (float sy : {-2.35f, 2.35f}) {
      mb.add_box(sx, sy, 0.26f, 0.34f, 0.34f, 0.52f, 0x5c5750u);
    }
  }
  mb.add_box(-1.6f, 0, 0.48f + 1.6f, 5.8f, 4.2f, 3.2f, 0xeae1d1u);
  for (float px : {-4.48f, 1.28f}) {
    for (float py : {-2.08f, 2.08f}) {
      mb.add_box(px, py, 0.48f + 1.6f, 0.19f, 0.19f, 3.2f, 0x563c28u);
    }
  }
  mb.add_gable_roof(-1.6f, 0, 0.48f + 3.2f, 5.8f, 4.2f, 1.35f, 0x364854u, 0xddd3c2u, 0.48f, 0.50f);
  for (int rx = -2; rx <= 2; ++rx) {
    float ex = -1.6f + static_cast<float>(rx) * 1.2f;
    mb.add_box(ex, 2.35f, 0.48f + 3.14f, 0.10f, 0.60f, 0.10f, 0x4c3423u, {-0.45f, 0, 0});
    mb.add_box(ex, -2.35f, 0.48f + 3.14f, 0.10f, 0.60f, 0.10f, 0x4c3423u, {0.45f, 0, 0});
  }
  mb.add_box(-1.6f, 0, 0.48f + 3.95f, 2.8f, 1.4f, 0.7f, 0xefe7d8u);
  mb.add_box(-1.6f, 0, 0.48f + 4.34f, 3.0f, 1.56f, 0.12f, 0x364854u);
  mb.add_recessed_window(-1.6f, 2.1f, 2.15f, 2.2f, 1.0f, MeshBuilder::FaceAxis::PosY, 0x4d3626u);
  mb.add_recessed_window(-4.5f, 0.0f, 2.15f, 0.95f, 0.95f, MeshBuilder::FaceAxis::NegX, 0x4d3626u);
  mb.add_door(-3.7f, 2.1f, 0.48f, 0.9f, 1.9f, 1.0f, 0x3e5361u, 0x4a3322u);
  for (int j = 0; j < 2; ++j) {
    float sx = 3.1f + j * 2.35f;
    float h = 5.4f + j * 1.1f;
    mb.add_cyl(sx, -0.3f, 0.18f, 1.08f, 1.04f, 0.36f, 14, 0x6b665eu);
    mb.add_cyl(sx, -0.3f, h * 0.5f + 0.2f, 0.92f, 0.92f, h, 14, 0x8c9699u);
    for (float rz : {1.4f, 3.0f, 4.5f}) {
      mb.add_cyl(sx, -0.3f, rz, 0.98f, 0.98f, 0.14f, 14, 0x434b50u);
    }
    mb.add_cone(sx, -0.3f, h + 0.68f, 1.04f, 0.98f, 14, 0x3b4d57u);
  }
  mb.add_box(1.6f, -0.3f, 3.85f, 4.8f, 0.85f, 0.16f, 0x465258u);
  mb.add_cyl(1.6f, -0.3f, 4.65f, 0.18f, 0.18f, 4.8f, 10, 0x8f5239u, {0.0f, PI_F * 0.5f, 0.0f});
}

void build_station_tecton(MeshBuilder& mb) {
  mb.add_box(-2.4f, -0.2f, 0.22f, 6.0f, 4.6f, 0.44f, 0x635e57u);
  mb.add_box(-2.4f, -0.2f, 0.43f, 6.10f, 4.70f, 0.09f, 0x7a746bu);
  for (float sx : {-5.35f, 0.55f}) {
    for (float sy : {-2.45f, 2.05f}) {
      mb.add_box(sx, sy, 0.24f, 0.34f, 0.34f, 0.48f, 0x524e48u);
    }
  }
  mb.add_box(-2.4f, -0.2f, 0.44f + 1.35f, 5.4f, 4.0f, 2.7f, 0xe6dccau);
  for (float px : {-5.08f, 0.28f}) {
    for (float py : {-2.18f, 1.78f}) {
      mb.add_box(px, py, 0.44f + 1.35f, 0.20f, 0.20f, 2.7f, 0x4a3322u);
    }
  }
  mb.add_gable_roof(-2.4f, -0.2f, 0.44f + 2.7f, 5.4f, 4.0f, 1.20f, 0x6d3d2eu, 0xd9cebau, 0.56f, 0.58f, 0x3b2a1cu);
  add_bargeboards(mb, -2.4f, -0.2f, 0.44f + 2.7f, 5.4f, 4.0f, 1.20f, 0.56f, 0.58f, 0x382518u);
  for (int rx = -2; rx <= 2; ++rx) {
    float ex = -2.4f + static_cast<float>(rx) * 1.12f;
    mb.add_box(ex, 2.08f, 0.44f + 2.65f, 0.10f, 0.64f, 0.10f, 0x422d1eu, {-0.40f, 0, 0});
    mb.add_box(ex, -2.48f, 0.44f + 2.65f, 0.10f, 0.64f, 0.10f, 0x422d1eu, {0.40f, 0, 0});
  }
  // Covered office porch & timber posts framing entrance
  mb.add_box(-3.6f, 2.35f, 0.20f, 2.6f, 1.25f, 0.36f, 0x664930u);
  mb.add_box(-3.6f, 2.35f, 2.32f, 2.8f, 1.38f, 0.11f, 0x633729u, {-0.24f, 0, 0});
  for (float px : {-4.80f, -2.42f}) {
    mb.add_cyl(px, 2.86f, 1.28f, 0.085f, 0.09f, 1.96f, 8, 0x4a3322u);
    mb.add_box(px + (px < -3.6f ? 0.15f : -0.15f), 2.86f, 2.00f, 0.30f, 0.08f, 0.08f, 0x3a2719u, {0, px < -3.6f ? -0.78f : 0.78f, 0});
  }
  mb.add_box(-4.2f, -1.2f, 0.44f + 3.4f, 0.48f, 0.48f, 1.45f, 0x5c5750u);
  mb.add_box(-4.2f, -1.2f, 0.44f + 4.15f, 0.60f, 0.60f, 0.12f, 0x44403bu);
  mb.add_recessed_window(-1.55f, 1.8f, 1.85f, 1.7f, 0.92f, MeshBuilder::FaceAxis::PosY, 0x463222u);
  mb.add_recessed_window(-5.1f, -0.2f, 1.85f, 0.85f, 0.85f, MeshBuilder::FaceAxis::NegX, 0x463222u);
  mb.add_door(-3.9f, 1.8f, 0.44f, 0.88f, 1.82f, 1.0f, 0x4e3522u, 0x382517u);

  // 2-story weathered cedar/stone construction frame beside crane + lumber stack
  mb.add_box(3.4f, -0.6f, 0.20f, 4.4f, 3.4f, 0.40f, 0x67625bu);
  for (float cx : {1.5f, 3.4f, 5.3f}) {
    for (float cy : {-2.0f, 0.8f}) {
      mb.add_box(cx, cy, 0.42f, 0.36f, 0.36f, 0.18f, 0x56524cu);
      mb.add_box(cx, cy, 2.3f, 0.22f, 0.22f, 4.2f, 0x855834u);
    }
  }
  mb.add_box(3.4f, -0.6f, 2.3f, 4.15f, 3.15f, 0.18f, 0x6c4628u);
  mb.add_box(3.4f, -0.6f, 4.35f, 4.15f, 3.15f, 0.18f, 0x6c4628u);
  mb.add_box(2.45f, 0.82f, 1.35f, 1.95f, 0.09f, 0.09f, 0x6c4628u, {0, 0.72f, 0});
  mb.add_box(4.35f, 0.82f, 3.35f, 1.95f, 0.09f, 0.09f, 0x6c4628u, {0, -0.72f, 0});
  mb.add_box(1.1f, 2.15f, 0.42f, 1.45f, 0.72f, 0.42f, 0x94683eu);
  mb.add_box(1.1f, 2.15f, 0.78f, 1.25f, 0.56f, 0.32f, 0x7d5532u);
  // Sawhorses, cross-stacked cedar lumber, tool crates & scaffolding handrail
  add_sawhorse(mb, -0.55f, 2.65f, 0.0f, 0.12f);
  add_sawhorse(mb, 0.85f, 2.85f, 0.0f, -0.10f);
  mb.add_box(0.15f, 2.75f, 0.78f, 2.45f, 0.44f, 0.10f, 0x9c7044u, {0, 0, 0.04f});
  mb.add_box(3.4f, 0.86f, 3.25f, 4.10f, 0.08f, 0.08f, 0x855834u);
  mb.add_box(-0.75f, 1.95f, 0.30f, 0.62f, 0.48f, 0.46f, 0x6e4a2cu);
  mb.add_box(2.55f, 2.20f, 0.28f, 0.54f, 0.54f, 0.42f, 0x5c3e26u);

  // Open-lattice tower crane in weathered industrial ochre-steel
  float tx = 4.2f, ty = 1.6f;
  mb.add_box(tx, ty, 0.38f, 1.9f, 1.9f, 0.76f, 0x5c6066u);
  for (float lx : {-0.36f, 0.36f}) {
    for (float ly : {-0.36f, 0.36f}) {
      mb.add_box(tx + lx, ty + ly, 5.4f, 0.10f, 0.10f, 9.6f, 0xa37430u);
    }
  }
  for (int rz = 1; rz < 9; ++rz) {
    float z = 0.8f + rz * 1.05f;
    mb.add_box(tx, ty, z, 0.82f, 0.82f, 0.07f, 0x8a6126u);
    mb.add_box(tx, ty + 0.36f, z - 0.52f, 0.92f, 0.05f, 0.05f, 0x8a6126u, {0, (rz % 2 ? 0.78f : -0.78f), 0});
    mb.add_box(tx, ty - 0.36f, z - 0.52f, 0.92f, 0.05f, 0.05f, 0x8a6126u, {0, (rz % 2 ? -0.78f : 0.78f), 0});
  }
  mb.add_box(tx, ty, 10.45f, 0.95f, 0.95f, 0.85f, 0x353a40u);
  mb.add_box(tx - 3.2f, ty, 10.95f, 12.6f, 0.62f, 0.46f, 0xa37430u);
  mb.add_box(tx + 3.4f, ty, 10.75f, 2.1f, 0.95f, 0.88f, 0x565b62u);
  mb.add_cone(tx, ty, 11.75f, 0.42f, 1.3f, 4, 0x8a6126u, {0, 0, PI_F * 0.25f});
  mb.add_cyl(tx - 7.8f, ty, 8.6f, 0.045f, 0.045f, 4.5f, 6, 0x2d3236u);
  mb.add_box(tx - 7.8f, ty, 6.2f, 1.7f, 0.85f, 0.65f, 0x8f6136u);
}

void build_station_csiro(MeshBuilder& mb) {
  mb.add_box(0, 0, 1.15f, 7.6f, 5.8f, 0.24f, 0x7c5c3eu);
  for (float px : {-3.4f, 0.0f, 3.4f}) {
    for (float py : {-2.5f, 2.5f}) {
      mb.add_cyl(px, py, 0.58f, 0.14f, 0.16f, 1.25f, 8, 0x523b28u);
    }
  }
  for (float px : {-1.7f, 1.7f}) {
    mb.add_box(px, 2.5f, 0.58f, 3.3f, 0.09f, 0.09f, 0x4a3524u, {0, 0.30f, 0});
  }
  mb.add_box(-0.6f, 0.2f, 1.27f + 1.5f, 5.8f, 4.0f, 3.0f, 0xebe3d4u);
  for (float px : {-3.48f, 2.28f}) {
    for (float py : {-1.78f, 2.18f}) {
      mb.add_box(px, py, 1.27f + 1.5f, 0.17f, 0.17f, 3.0f, 0x563c28u);
    }
  }
  mb.add_gable_roof(-0.6f, 0.2f, 1.27f + 3.0f, 5.8f, 4.0f, 1.35f, 0x39515eu, 0xdcd3c3u, 0.48f, 0.50f);
  for (int rx = -2; rx <= 2; ++rx) {
    float ex = -0.6f + static_cast<float>(rx) * 1.2f;
    mb.add_box(ex, 2.42f, 1.27f + 2.95f, 0.09f, 0.56f, 0.09f, 0x4c3423u, {-0.45f, 0, 0});
  }
  mb.add_recessed_window(0.8f, 2.2f, 2.85f, 1.5f, 0.92f, MeshBuilder::FaceAxis::PosY, 0x4d3626u);
  mb.add_recessed_window(-3.5f, 0.2f, 2.85f, 0.90f, 0.90f, MeshBuilder::FaceAxis::NegX, 0x4d3626u);
  mb.add_door(-2.2f, 2.2f, 1.27f, 0.88f, 1.85f, 1.0f, 0x4e3928u);
  mb.add_box(0.8f, 1.0f, 1.27f + 3.85f, 1.84f, 1.20f, 0.06f, 0x9ea7adu, {-0.56f, 0, 0});
  mb.add_box(0.8f, 1.0f, 1.27f + 3.88f, 1.72f, 1.08f, 0.06f, 0x26415cu, {-0.56f, 0, 0});
  mb.add_cyl(2.9f, 1.8f, 3.4f, 0.10f, 0.07f, 4.4f, 8, 0xc4ccd0u);
  mb.add_box(2.9f, 1.8f, 5.4f, 1.1f, 0.06f, 0.06f, 0x566066u);
  for (float sx : {-0.5f, 0.5f}) {
    mb.add_cyl(2.9f + sx, 1.8f, 5.56f, 0.08f, 0.05f, 0.22f, 8, 0xc98c3eu);
  }
}

void build_station_didactate(MeshBuilder& mb) {
  mb.add_box(0, 0, 0.24f, 9.2f, 5.6f, 0.48f, 0x656058u);
  mb.add_box(0, 0, 0.47f, 9.28f, 5.68f, 0.09f, 0x7c766cu);
  for (float sx : {-4.55f, 4.55f}) {
    for (float sy : {-2.75f, 2.75f}) {
      mb.add_box(sx, sy, 0.26f, 0.34f, 0.34f, 0.52f, 0x534e47u);
    }
  }
  mb.add_box(1.1f, 0, 0.48f + 1.65f, 6.2f, 4.6f, 3.3f, 0xe5dac6u);
  for (float px : {-1.98f, 4.18f}) {
    for (float py : {-2.28f, 2.28f}) {
      mb.add_box(px, py, 0.48f + 1.65f, 0.20f, 0.20f, 3.3f, 0x4a3220u);
    }
  }
  mb.add_gable_roof(1.1f, 0, 0.48f + 3.3f, 6.2f, 4.6f, 1.65f, 0x6a3c2du, 0xd8cbb4u, 0.58f, 0.64f, 0x38271au);
  add_bargeboards(mb, 1.1f, 0, 0.48f + 3.3f, 6.2f, 4.6f, 1.65f, 0.58f, 0.64f, 0x382518u);
  for (int rx = -2; rx <= 2; ++rx) {
    float ex = 1.1f + static_cast<float>(rx) * 1.35f;
    mb.add_box(ex, 2.58f, 0.48f + 3.22f, 0.11f, 0.70f, 0.11f, 0x46301fu, {-0.46f, 0, 0});
    mb.add_box(ex, -2.58f, 0.48f + 3.22f, 0.11f, 0.70f, 0.11f, 0x46301fu, {0.46f, 0, 0});
  }
  mb.add_box(2.8f, -1.3f, 0.48f + 3.3f + 1.15f, 0.54f, 0.54f, 1.55f, 0x5c5750u);
  mb.add_box(2.8f, -1.3f, 0.48f + 3.3f + 1.95f, 0.66f, 0.66f, 0.12f, 0x433f3au);
  // Deeper veranda deck, steps, canopy & heavy cedar posts with knee braces
  mb.add_box(1.1f, 2.95f, 0.22f, 5.9f, 1.55f, 0.36f, 0x65482fu);
  mb.add_box(0.0f, 3.85f, 0.10f, 1.65f, 0.46f, 0.18f, 0x6c665du);
  mb.add_box(1.1f, 2.95f, 0.48f + 2.34f, 6.2f, 1.55f, 0.14f, 0x5e3628u, {-0.22f, 0, 0});
  for (float px : {-1.5f, 0.2f, 1.9f, 3.6f}) {
    mb.add_cyl(px, 3.54f, 1.55f, 0.115f, 0.12f, 2.15f, 8, 0x4a3220u);
    mb.add_box(px + (px < 1.0f ? 0.17f : -0.17f), 3.54f, 2.36f, 0.34f, 0.09f, 0.09f, 0x3b2718u, {0, px < 1.0f ? -0.78f : 0.78f, 0});
  }
  mb.add_recessed_window(2.4f, 2.3f, 2.25f, 1.4f, 1.05f, MeshBuilder::FaceAxis::PosY, 0x463222u);
  add_window_shutters(mb, 2.4f, 2.3f, 2.25f, 1.4f, 1.05f, 0x344649u);
  mb.add_recessed_window(4.2f, 0.0f, 2.25f, 1.0f, 1.0f, MeshBuilder::FaceAxis::PosX, 0x463222u);
  mb.add_door(0.0f, 2.3f, 0.48f, 1.15f, 2.0f, 1.0f, 0x4d3421u, 0x382517u);
  // Courtyard flower planters, entryway lantern bracket & terrace bollards
  add_planter(mb, 2.35f, 3.32f, 0.36f, 1.15f, 0.52f);
  add_planter(mb, -1.65f, 3.32f, 0.36f, 0.92f, 0.52f);
  mb.add_box(0.84f, 2.48f, 2.15f, 0.08f, 0.28f, 0.08f, 0x262b30u);
  mb.add_box(0.84f, 2.60f, 2.00f, 0.18f, 0.18f, 0.24f, 0xe8b264u);
  mb.add_cyl(-2.1f, 3.65f, 0.52f, 0.11f, 0.13f, 0.72f, 7, 0x4a3322u);
  mb.add_cyl(3.8f, 3.65f, 0.52f, 0.11f, 0.13f, 0.72f, 7, 0x4a3322u);

  // Clock tower with heavy timber pilasters & weathered charcoal slate / oxidized copper cupola
  float tx = -3.1f;
  mb.add_box(tx, 0, 0.48f + 0.55f, 2.96f, 2.96f, 1.10f, 0x625d56u);
  mb.add_box(tx, 0, 0.48f + 3.1f, 2.8f, 2.8f, 6.2f, 0xdfd1b8u);
  for (float px : {tx - 1.38f, tx + 1.38f}) {
    for (float py : {-1.38f, 1.38f}) {
      mb.add_box(px, py, 0.48f + 3.1f, 0.20f, 0.20f, 6.2f, 0x4a3220u);
    }
  }
  mb.add_box(tx, 0, 0.48f + 6.18f, 3.08f, 3.08f, 0.20f, 0x4a3220u);
  mb.add_box(tx, 0, 0.48f + 6.34f, 3.24f, 3.24f, 0.18f, 0x31383fu);
  mb.add_cone(tx, 0, 0.48f + 7.62f, 2.22f, 2.50f, 4, 0x3a4a46u, {0, 0, PI_F * 0.25f});
  mb.add_cyl(tx, 0, 0.48f + 9.02f, 0.05f, 0.03f, 0.58f, 6, 0x262b2fu);
  mb.add_cyl(tx, 1.44f, 0.48f + 4.9f, 0.72f, 0.72f, 0.14f, 16, 0x3e2d1fu, {PI_F * 0.5f, 0, 0});
  mb.add_cyl(tx, 1.47f, 0.48f + 4.9f, 0.62f, 0.62f, 0.10f, 16, 0xefe3cbu, {PI_F * 0.5f, 0, 0});
  mb.add_box(tx, 1.54f, 0.48f + 5.08f, 0.07f, 0.04f, 0.42f, 0x22262au);  // clock minute hand
  mb.add_box(tx + 0.16f, 1.54f, 0.48f + 4.9f, 0.30f, 0.04f, 0.07f, 0x22262au);
  mb.add_recessed_window(tx, 1.4f, 0.48f + 2.5f, 0.85f, 1.1f, MeshBuilder::FaceAxis::PosY, 0x463222u);
}

void build_station_yom(MeshBuilder& mb) {
  mb.add_box(0, 0, 0.22f, 10.6f, 5.4f, 0.44f, 0x706b63u);
  mb.add_box(0, 0, 0.43f, 10.68f, 5.48f, 0.08f, 0x837d74u);
  for (float sx : {-5.25f, 5.25f}) {
    for (float sy : {-2.65f, 2.65f}) {
      mb.add_box(sx, sy, 0.24f, 0.34f, 0.34f, 0.48f, 0x5f5a53u);
    }
  }
  mb.add_box(-2.2f, -0.3f, 0.44f + 1.65f, 5.4f, 4.2f, 3.3f, 0xece4d5u);
  for (float px : {-4.88f, 0.48f}) {
    for (float py : {-2.38f, 1.78f}) {
      mb.add_box(px, py, 0.44f + 1.65f, 0.18f, 0.18f, 3.3f, 0x5a3f2bu);
    }
  }
  mb.add_gable_roof(-2.2f, -0.3f, 0.44f + 3.3f, 5.4f, 4.2f, 1.4f, 0x43515eu, 0xded4c2u, 0.48f, 0.50f);
  for (int rx = -2; rx <= 2; ++rx) {
    float ex = -2.2f + static_cast<float>(rx) * 1.15f;
    mb.add_box(ex, 1.98f, 0.44f + 3.24f, 0.09f, 0.54f, 0.09f, 0x4e3523u, {-0.45f, 0, 0});
  }
  mb.add_recessed_window(-2.2f, 1.8f, 2.2f, 2.1f, 1.0f, MeshBuilder::FaceAxis::PosY, 0x4a3525u);
  mb.add_recessed_window(-4.9f, -0.3f, 2.2f, 0.90f, 0.95f, MeshBuilder::FaceAxis::NegX, 0x4a3525u);
  mb.add_door(-4.1f, 1.8f, 0.44f, 0.9f, 1.9f, 1.0f, 0x5a3e29u, 0x3b281au);

  // Loading canopy with weathered slate roof & warm timber fascia
  mb.add_box(3.0f, 0.2f, 3.12f, 4.8f, 3.4f, 0.16f, 0x38454eu);
  mb.add_box(3.0f, 0.2f, 2.98f, 4.88f, 3.48f, 0.12f, 0x684a32u);
  for (float px : {1.0f, 5.0f}) {
    for (float py : {-1.2f, 1.5f}) {
      mb.add_cyl(px, py, 1.75f, 0.11f, 0.11f, 2.65f, 8, 0x3c4652u);
    }
  }
  mb.add_box(1.5f, -0.6f, 0.85f, 0.95f, 0.95f, 0.8f, 0xa87a48u);
  mb.add_box(1.5f, -0.6f, 1.55f, 0.75f, 0.75f, 0.6f, 0xb88954u);

  // Delivery van in natural cream & muted slate-teal trim
  float vx = 3.1f, vy = 0.7f;
  mb.add_box(vx - 0.35f, vy, 1.25f, 2.6f, 1.55f, 1.35f, 0xf2ece0u);
  mb.add_box(vx - 0.35f, vy, 1.15f, 2.64f, 1.59f, 0.22f, 0x3d5566u);
  mb.add_box(vx + 1.25f, vy, 0.98f, 0.95f, 1.48f, 0.85f, 0xe7dfd1u);
  mb.add_box(vx + 1.08f, vy, 1.46f, 0.62f, 1.38f, 0.56f, 0x3d5a6eu, {0, -0.25f, 0});
  for (float wx : {vx - 1.1f, vx + 1.15f}) {
    for (float wy : {vy - 0.78f, vy + 0.78f}) {
      mb.add_cyl(wx, wy, 0.68f, 0.34f, 0.34f, 0.20f, 12, 0x23272cu, {PI_F * 0.5f, 0, 0});
    }
  }
  // Yard lantern post in cast iron & weathered slate
  mb.add_cyl(5.4f, 1.6f, 2.1f, 0.09f, 0.09f, 3.4f, 8, 0x363e45u);
  mb.add_box(5.4f, 1.6f, 3.85f, 0.38f, 0.38f, 0.42f, 0xd99b4eu);
  mb.add_cone(5.4f, 1.6f, 4.18f, 0.46f, 0.34f, 8, 0x334148u);
}

// ---------------------------------------------------------------------------
// 8 Project Emblems

void build_emblem_loop(MeshBuilder& mb) {
  mb.add_box(0, 0, 0.42f, 0.44f, 0.34f, 0.84f, 0x8a6242u);
  mb.add_box(0, 0, 0.92f, 0.84f, 0.64f, 0.08f, 0xa87b56u, {0.42f, 0, 0});
  mb.add_box(-0.22f, 0.03f, 0.98f, 0.38f, 0.52f, 0.07f, 0xfff5e0u, {0.42f, -0.16f, 0});
  mb.add_box(0.22f, 0.03f, 0.98f, 0.38f, 0.52f, 0.07f, 0xfff5e0u, {0.42f, 0.16f, 0});
  mb.add_box(0, 0.02f, 0.96f, 0.08f, 0.52f, 0.08f, 0xf39a4bu, {0.42f, 0, 0});
}

void build_emblem_loomwool(MeshBuilder& mb) {
  for (float sx : {-0.46f, 0.46f}) mb.add_box(sx, 0, 0.72f, 0.10f, 0.14f, 1.44f, 0x8a5e3bu);
  mb.add_box(0, 0, 0.08f, 1.06f, 0.20f, 0.12f, 0x6e482bu);
  mb.add_box(0, 0, 1.38f, 1.06f, 0.16f, 0.12f, 0x6e482bu);
  static constexpr uint32_t kCols[5] = {0xf7a06du, 0xffe08fu, 0x96d6b8u, 0xf2846bu, 0xfff2d9u};
  for (int k = 0; k < 5; ++k) mb.add_box(0, 0, 0.34f + k * 0.19f, 0.82f, 0.06f, 0.15f, kCols[k]);
  for (int k = -2; k <= 2; ++k) mb.add_box(k * 0.16f, 0.04f, 0.75f, 0.028f, 0.028f, 1.12f, 0xfff6e3u);
}

void build_emblem_un_pituto(MeshBuilder& mb) {
  mb.add_box(0, 0, 0.24f, 0.92f, 0.48f, 0.42f, 0xe26c4cu);
  mb.add_box(0, 0, 0.48f, 0.96f, 0.52f, 0.08f, 0xb3462cu);
  mb.add_box(-0.03f, 0.06f, 0.98f, 0.09f, 0.07f, 0.95f, 0xb07d4fu, {0, 0.62f, 0});
  mb.add_box(0.26f, 0.06f, 1.24f, 0.34f, 0.13f, 0.13f, 0xeef2f5u, {0, 0.62f, 0});
  mb.add_box(0.03f, -0.06f, 0.98f, 0.09f, 0.06f, 0.92f, 0xdce4eau, {0, -0.62f, 0});
}

void build_emblem_didactate(MeshBuilder& mb) {
  mb.add_box(-0.24f, 0, 0.20f, 0.44f, 0.58f, 0.08f, 0xfff4dfu, {0.1f, -0.22f, 0});
  mb.add_box(0.24f, 0, 0.20f, 0.44f, 0.58f, 0.08f, 0xfff4dfu, {0.1f, 0.22f, 0});
  mb.add_box(0, 0, 0.14f, 0.94f, 0.60f, 0.07f, 0x6b55b8u);
  struct Node { float x, y, z; uint32_t col; };
  static constexpr Node kNodes[4] = {
      {0, 0, 0.72f, 0xb396ffu}, {-0.30f, 0.12f, 1.08f, 0xffd080u},
      {0.30f, -0.10f, 1.12f, 0x9ee3ffu}, {0.02f, 0.06f, 1.42f, 0xfff2b8u},
  };
  for (const auto& n : kNodes) mb.add_cyl(n.x, n.y, n.z, 0.13f, 0.13f, 0.16f, 10, n.col);
  Vec3 p1[3] = {{0, 0, 0.22f}, {0, 0, 0.72f}, {-0.30f, 0.12f, 1.08f}};
  float r1[3] = {0.025f, 0.025f, 0.02f};
  mb.add_tube(p1, r1, 3, 5, 0xede6ffu);
  Vec3 p2[3] = {{0, 0, 0.72f}, {0.30f, -0.10f, 1.12f}, {0.02f, 0.06f, 1.42f}};
  float r2[3] = {0.025f, 0.022f, 0.02f};
  mb.add_tube(p2, r2, 3, 5, 0xede6ffu);
}

void build_emblem_nowinvest(MeshBuilder& mb) {
  mb.add_box(0, 0, 0.08f, 1.05f, 0.42f, 0.12f, 0x364c63u);
  struct Bar { float x, h; uint32_t col; };
  static constexpr Bar kBars[4] = {
      {-0.34f, 0.38f, 0x6cb0c2u}, {-0.11f, 0.64f, 0x7fd1bfu},
      {0.11f, 0.90f, 0x9ee8b4u}, {0.34f, 1.24f, 0xffd078u},
  };
  for (const auto& b : kBars) mb.add_box(b.x, 0, 0.14f + b.h * 0.5f, 0.15f, 0.15f, b.h, b.col);
  Vec3 line[4] = {{-0.36f, 0.15f, 0.54f}, {-0.11f, 0.15f, 0.80f}, {0.11f, 0.15f, 1.06f}, {0.36f, 0.15f, 1.44f}};
  float lr[4] = {0.032f, 0.032f, 0.032f, 0.032f};
  mb.add_tube(line, lr, 4, 6, 0xfff0b3u);
}

void build_emblem_hope(MeshBuilder& mb) {
  mb.add_box(0, 0, 0.16f, 1.18f, 0.36f, 0.18f, 0xfff7e8u, {0.18f, 0, 0});
  mb.add_cone(0.66f, 0, 0.18f, 0.17f, 0.32f, 8, 0x3c7ca3u, {0.18f, PI_F * 0.5f, 0});
  mb.add_cyl(0, 0, 0.92f, 0.03f, 0.02f, 1.48f, 8, 0x94663cu, {0.18f, 0, 0});
  ColorRGB cs = MeshBuilder::hex_tint(0xfff6deu);
  uint32_t v0 = mb.add_point_b(0.02f, -0.02f, 0.32f, cs, 1.0f);
  uint32_t v1 = mb.add_point_b(-0.48f, -0.18f, 0.36f, cs, 0.94f);
  uint32_t v2 = mb.add_point_b(0.0f, -0.28f, 1.62f, cs, 1.15f);
  mb.add_tri(v0, v1, v2);
  mb.add_tri(v0, v2, v1);
  ColorRGB cj = MeshBuilder::hex_tint(0xffe8b8u);
  uint32_t j0 = mb.add_point_b(0.05f, -0.02f, 0.32f, cj, 0.98f);
  uint32_t j1 = mb.add_point_b(0.62f, -0.02f, 0.26f, cj, 0.92f);
  uint32_t j2 = mb.add_point_b(0.02f, -0.26f, 1.44f, cj, 1.12f);
  mb.add_tri(j0, j2, j1);
  mb.add_tri(j0, j1, j2);
}

void build_emblem_the_right_life(MeshBuilder& mb) {
  mb.add_box(0, 0, 0.08f, 1.18f, 0.58f, 0.16f, 0x757b87u);
  mb.add_box(-0.38f, 0, 0.68f, 0.24f, 0.32f, 1.05f, 0x9ea5b2u);
  mb.add_box(0.38f, 0, 0.68f, 0.24f, 0.32f, 1.05f, 0x9ea5b2u);
  mb.add_box(0, 0, 1.28f, 1.08f, 0.36f, 0.24f, 0xb2b8c4u);
  mb.add_gable_roof(0, 0, 1.40f, 1.12f, 0.38f, 0.28f, 0x888e9cu, 0x888e9cu, 0.05f, 0.05f);
  mb.add_box(0, 0, 0.68f, 0.48f, 0.08f, 0.88f, 0xa8e2ffu, {0, 0, 0}, 1.4f, 1.2f);
}

void build_emblem_lontra(MeshBuilder& mb) {
  mb.add_box(0, 0, 0.07f, 1.04f, 0.46f, 0.12f, 0x856347u);
  mb.add_cyl(-0.10f, 0, 0.34f, 0.23f, 0.19f, 0.62f, 10, 0x7d583eu, {0, 1.25f, 0});
  mb.add_cyl(0.22f, 0, 0.62f, 0.18f, 0.15f, 0.34f, 10, 0x8f674bu, {0, 0.35f, 0});
  mb.add_cyl(0.28f, 0, 0.56f, 0.12f, 0.11f, 0.20f, 8, 0xedd6b9u, {0, 1.3f, 0});
  mb.add_cone(-0.52f, 0, 0.22f, 0.12f, 0.56f, 8, 0x664631u, {0, -1.35f, 0});
  mb.add_box(0.41f, 0, 0.64f, 0.06f, 0.07f, 0.06f, 0x241d19u);
}

// ---------------------------------------------------------------------------
// Cairn Props, Cinema, Keeper Cottage & Fauna

void build_cairn_easel(MeshBuilder& mb) {
  mb.add_box(-0.22f, 0, 0.85f, 0.06f, 0.06f, 1.75f, 0x7a5436u, {0.14f, 0.15f, 0});
  mb.add_box(0.22f, 0, 0.85f, 0.06f, 0.06f, 1.75f, 0x7a5436u, {0.14f, -0.15f, 0});
  mb.add_box(0, -0.35f, 0.82f, 0.06f, 0.06f, 1.65f, 0x63422au, {-0.32f, 0, 0});
  mb.add_box(0, 0.08f, 1.15f, 0.76f, 0.05f, 0.60f, 0xf5efe3u, {0.14f, 0, 0});
  mb.add_box(0, 0.11f, 1.16f, 0.62f, 0.03f, 0.46f, 0x6aa1c7u, {0.14f, 0, 0});
}

void build_cairn_kiosk(MeshBuilder& mb) {
  mb.add_box(0, 0, 0.38f, 0.88f, 0.56f, 0.76f, 0x996c45u);
  mb.add_box(-0.22f, 0, 0.82f, 0.24f, 0.32f, 0.18f, 0xe66c57u);
  mb.add_box(0.18f, 0, 0.82f, 0.26f, 0.32f, 0.18f, 0xf2c66du);
  for (float sx : {-0.40f, 0.40f}) mb.add_box(sx, 0, 1.15f, 0.05f, 0.05f, 0.80f, 0x5b412du);
  mb.add_box(0, 0, 1.56f, 1.0f, 0.68f, 0.08f, 0xd95843u, {0.18f, 0, 0});
}

void build_cairn_techo(MeshBuilder& mb) {
  for (float px : {-0.42f, 0.42f}) {
    for (float py : {-0.34f, 0.34f}) mb.add_cyl(px, py, 0.22f, 0.05f, 0.05f, 0.44f, 8, 0x563c28u);
  }
  mb.add_box(0, 0, 0.46f, 0.98f, 0.82f, 0.08f, 0x7c593du);
  mb.add_box(0, 0, 0.86f, 0.88f, 0.74f, 0.72f, 0xb78c5eu);
  mb.add_gable_roof(0, 0, 1.22f, 0.98f, 0.86f, 0.38f, 0x3f7399u, 0xb78c5eu, 0.10f, 0.12f);
}

void build_cinema_bench(MeshBuilder& mb) {
  for (float lx : {-1.05f, 1.05f}) {
    for (float ly : {-0.22f, 0.22f}) mb.add_box(lx, ly, 0.22f, 0.08f, 0.08f, 0.44f, 0x423124u);
    mb.add_box(lx, 0.26f, 0.66f, 0.08f, 0.08f, 0.56f, 0x423124u, {0.18f, 0, 0});
  }
  for (float sy : {-0.18f, 0.0f, 0.18f}) mb.add_box(0, sy, 0.45f, 2.4f, 0.14f, 0.06f, 0x856142u);
  for (float sz : {0.64f, 0.84f}) mb.add_box(0, 0.28f + (sz - 0.64f) * 0.18f, sz, 2.4f, 0.06f, 0.14f, 0x856142u, {0.18f, 0, 0});
}

void build_cinema_projector(MeshBuilder& mb) {
  for (float ang : {0.0f, 2.09f, 4.19f}) {
    float dx = std::cos(ang) * 0.42f, dy = std::sin(ang) * 0.42f;
    Vec3 pts[2] = {{0, 0, 1.60f}, {dx, dy, 0.0f}};
    float rs[2] = {0.036f, 0.025f};
    mb.add_tube(pts, rs, 2, 6, 0x363940u);
  }
  mb.add_box(0, 0, 1.78f, 0.76f, 0.48f, 0.50f, 0x2b2e35u);
  mb.add_cyl(0.42f, 0, 1.78f, 0.11f, 0.16f, 0.28f, 10, 0x969ea8u, {0, PI_F * 0.5f, 0});
  for (float rx : {-0.16f, 0.16f}) mb.add_cyl(rx, 0, 2.20f, 0.24f, 0.24f, 0.07f, 12, 0x5b616eu, {PI_F * 0.5f, 0, 0});
}

void build_lighthouse_keeper(MeshBuilder& mb, float slope) {
  float w = 5.0f, d = 4.0f, h = 2.6f;
  float plinth_extra = std::clamp(slope, 0.0f, 0.85f) * 1.4f;
  float plinth_h = 0.48f + plinth_extra;
  mb.add_box(0, 0, 0.48f - plinth_h * 0.5f, w + 0.34f, d + 0.34f, plinth_h, 0x6e6a66u);
  mb.add_box(0, 0, 0.47f, w + 0.40f, d + 0.40f, 0.08f, 0x827d75u);
  for (float sx : {-1.0f, 1.0f}) {
    for (float sy : {-1.0f, 1.0f}) {
      mb.add_box(sx * (w * 0.5f + 0.13f), sy * (d * 0.5f + 0.13f), 0.48f - plinth_h * 0.42f, 0.30f, 0.30f, plinth_h * 0.94f, 0x5c5853u);
    }
  }
  mb.add_box(0, 0, 0.48f + h * 0.5f, w, d, h, 0xe4dccdu);
  for (float px : {-w * 0.5f, w * 0.5f}) {
    for (float py : {-d * 0.5f, d * 0.5f}) {
      mb.add_box(px, py, 0.48f + h * 0.5f, 0.18f, 0.18f, h, 0x4d3422u);
    }
  }
  mb.add_gable_roof(0, 0, 0.48f + h, w, d, 1.75f, 0x333a42u, 0xd8d0c2u, 0.56f, 0.60f, 0x35261au);
  add_bargeboards(mb, 0, 0, 0.48f + h, w, d, 1.75f, 0.56f, 0.60f, 0x35261au);
  for (int rx = -2; rx <= 2; ++rx) {
    float ex = static_cast<float>(rx) * (w * 0.22f);
    mb.add_box(ex, d * 0.5f + 0.32f, 0.48f + h - 0.05f, 0.10f, 0.68f, 0.10f, 0x46301fu, {-0.48f, 0, 0});
  }
  mb.add_box(-1.5f, -0.6f, 0.48f + h + 1.3f, 0.54f, 0.54f, 1.5f, 0x58534cu);
  mb.add_box(-1.5f, -0.6f, 0.48f + h + 2.08f, 0.66f, 0.66f, 0.12f, 0x3e3b36u);
  mb.add_box(0.5f, d * 0.5f + 0.55f, 0.18f, 2.3f, 1.15f, 0.36f, 0x5d452fu);
  mb.add_box(-0.6f, d * 0.5f + 0.55f, 2.42f, 1.75f, 1.25f, 0.10f, 0x6c3d2eu, {-0.24f, 0, 0});
  for (float px : {-1.32f, 0.12f}) {
    mb.add_cyl(px, d * 0.5f + 1.05f, 1.34f, 0.075f, 0.075f, 1.98f, 8, 0x4a3220u);
  }
  mb.add_door(-0.6f, d * 0.5f, 0.48f, 0.88f, 1.82f, 1.0f, 0x663829u);
  mb.add_recessed_window(1.25f, d * 0.5f, 1.75f, 0.92f, 0.90f, MeshBuilder::FaceAxis::PosY, 0x4e3829u);
  mb.add_recessed_window(1.25f, -d * 0.5f, 1.75f, 0.92f, 0.90f, MeshBuilder::FaceAxis::NegY, 0x4e3829u);
  mb.add_recessed_window(-w * 0.5f, 0.0f, 1.75f, 0.82f, 0.82f, MeshBuilder::FaceAxis::NegX, 0x4e3829u);
}

void build_condor(MeshBuilder& mb) {
  mb.add_cyl(0, 0, 0, 0.18f, 0.14f, 1.15f, 10, 0x241f2cu, {PI_F * 0.5f, 0, 0});
  mb.add_cyl(0, 0.56f, 0.02f, 0.15f, 0.15f, 0.18f, 10, 0xf2ede2u, {PI_F * 0.5f, 0, 0});
  mb.add_cone(0, 0.75f, 0.02f, 0.11f, 0.34f, 8, 0x3c3040u, {-PI_F * 0.5f, 0, 0});
  for (float side : {-1.0f, 1.0f}) {
    mb.add_box(side * 1.15f, 0.06f, 0.14f, 2.2f, 0.68f, 0.05f, 0x2b2435u, {0, -side * 0.12f, -side * 0.15f});
    mb.add_box(side * 2.38f, -0.08f, 0.26f, 0.72f, 0.46f, 0.04f, 0x423a4eu, {0, -side * 0.16f, -side * 0.32f});
    mb.add_box(side * 0.95f, 0.12f, 0.15f, 1.3f, 0.22f, 0.06f, 0xe7e1d4u, {0, -side * 0.12f, -side * 0.15f});
  }
  mb.add_box(0, -0.68f, 0.03f, 0.62f, 0.46f, 0.04f, 0x241f2cu);
}

void build_seagull(MeshBuilder& mb) {
  mb.add_cyl(0, 0, 0, 0.08f, 0.06f, 0.65f, 8, 0xf6f3edu, {PI_F * 0.5f, 0, 0});
  mb.add_cone(0, 0.42f, 0.01f, 0.05f, 0.22f, 6, 0xe7a242u, {-PI_F * 0.5f, 0, 0});
  for (float side : {-1.0f, 1.0f}) {
    mb.add_box(side * 0.46f, 0.02f, 0.08f, 0.85f, 0.22f, 0.03f, 0xf2efe9u, {0, -side * 0.22f, -side * 0.12f});
    mb.add_box(side * 0.96f, -0.08f, 0.10f, 0.34f, 0.16f, 0.025f, 0x434c59u, {0, side * 0.14f, -side * 0.28f});
  }
}

}  // namespace

const MeshDesc& build_prop(int prop_id, uint32_t seed, float ground_slope, bool indexed) {
  static MeshBuilder mb;
  mb.clear();
  bool is_emblem = (prop_id >= 3 && prop_id <= 10);

  switch (prop_id) {
    case 0: build_house_valley(mb, seed, ground_slope); break;
    case 1: build_house_cabin(mb, seed, ground_slope); break;
    case 2: build_house_cottage(mb, seed, ground_slope); break;
    case 3: build_emblem_loop(mb); break;
    case 4: build_emblem_loomwool(mb); break;
    case 5: build_emblem_un_pituto(mb); break;
    case 6: build_emblem_didactate(mb); break;
    case 7: build_emblem_nowinvest(mb); break;
    case 8: build_emblem_hope(mb); break;
    case 9: build_emblem_the_right_life(mb); break;
    case 10: build_emblem_lontra(mb); break;
    case 11: build_station_tres60(mb); break;
    case 12: build_station_tecton(mb); break;
    case 13: build_station_csiro(mb); break;
    case 14: build_station_didactate(mb); break;
    case 15: build_station_yom(mb); break;
    case 16: build_cairn_easel(mb); break;
    case 17: build_cairn_kiosk(mb); break;
    case 18: build_cairn_techo(mb); break;
    case 19: build_cinema_bench(mb); break;
    case 20: build_cinema_projector(mb); break;
    case 21: build_lighthouse_keeper(mb, ground_slope); break;
    case 22: build_condor(mb); break;
    case 23: build_seagull(mb); break;
    default: build_house_valley(mb, seed, ground_slope); break;
  }

  float ao_min = is_emblem ? 0.78f : 0.50f;
  bool bake_ao = (prop_id < 22);
  return mb.finalize(indexed, 38.0f, bake_ao, ao_min, 1.04f, 0.0f, 1);
}

}  // namespace river
