#pragma once

#include <cstdint>
#include <vector>
#include "river_types.hpp"
#include "ao_baker.hpp"

namespace river {

/// Procedural C++20 mesh builder in Blender Z-up OR Three.js Y-up space.
/// Automatically converts points via b2t(bx, by, bz) when using Blender Z-up architectural helpers,
/// computes crease-angle normals (crisp architectural edges + smooth organic curves),
/// bakes fast hemisphere Ambient Occlusion, and emits indexed or non-indexed Three.js buffers.
class MeshBuilder {
 public:
  void clear();

  static ColorRGB hex_tint(uint32_t rgb_hex, float shade = 1.0f);

  uint32_t add_point(const Vec3& three_pos, const ColorRGB& c, float shade = 1.0f);
  uint32_t add_point_b(float bx, float by, float bz, const ColorRGB& c, float shade = 1.0f);

  void add_tri(uint32_t a, uint32_t b, uint32_t c);
  void add_quad(uint32_t a, uint32_t b, uint32_t c, uint32_t d);

  // Architecture / geometry helpers (accept Blender Z-up coordinates for seamless fidelity)
  void add_box(
      float cx, float cy, float cz,
      float sx, float sy, float sz,
      uint32_t rgb_hex,
      Vec3 rot_xyz = {0.0f, 0.0f, 0.0f},
      float shade_top = 1.08f,
      float shade_bot = 0.72f);

  void add_cyl(
      float cx, float cy, float cz,
      float r_bot, float r_top, float height,
      int segs, uint32_t rgb_hex,
      Vec3 rot_xyz = {0.0f, 0.0f, 0.0f},
      bool cap_top = true, bool cap_bot = true);

  void add_cone(
      float cx, float cy, float cz,
      float r, float height, int segs,
      uint32_t rgb_hex,
      Vec3 rot_xyz = {0.0f, 0.0f, 0.0f});

  void add_tube(
      const Vec3* pts_b, const float* radii, int count,
      int segs, uint32_t rgb_hex, float flute_amp = 0.0f);

  void add_gable_roof(
      float cx, float cy, float cz,
      float length, float width, float height,
      uint32_t roof_hex, uint32_t gable_hex,
      float overhang_x = 0.48f, float overhang_y = 0.52f,
      uint32_t ridge_hex = 0x4a3425u);

  enum class FaceAxis { PosY, NegY, PosX, NegX };

  /// Recessed timber window frame + reveal niche + mullion, recording Three.js window pane in windows_.
  void add_recessed_window(
      float bx, float by, float bz,
      float w, float h,
      FaceAxis axis,
      uint32_t frame_hex = 0x5a3e29u,
      uint32_t backing_hex = 0x24303au);

  void add_door(
      float bx, float by, float bz,
      float w, float h, float sy = 1.0f,
      uint32_t door_hex = 0x5a3b25u,
      uint32_t frame_hex = 0x3d281au);

  // Botanical helpers (accept Blender Z-up points, recording Three.js sprigs if enabled)
  void record_sprigs(bool enable) { record_sprigs_ = enable; }
  void add_plume(
      const Vec3& p_b, float angle, float w, float d, float h,
      uint32_t rgb_hex, float light, int n, float tilt, float rag,
      uint32_t& rng_state);

  /// Finalize geometry: computes crease-angle normals, bakes CPU AO, and outputs MeshDesc.
  /// aux_mode: 0 = none, 1 = windows (6 floats each), 2 = sprigs (7 floats each)
  const MeshDesc& finalize(
      bool indexed,
      float crease_deg = 38.0f,
      bool bake_ao = true,
      float ao_min = 0.52f,
      float ao_max = 1.04f,
      float ground_y = 0.0f,
      int aux_mode = 0);

  // Direct read access for world / terrain builders
  std::vector<float> windows;
  std::vector<float> sprigs;

 private:
  static float rand_u(uint32_t& s, float a, float b);

  // Staging buffers (arbitrary polygons before triangulation & crease splitting)
  std::vector<Vec3> raw_pos_;
  std::vector<ColorRGB> raw_col_;
  struct Tri { uint32_t a, b, c; };
  std::vector<Tri> raw_tris_;

  // Triangulated non-indexed soup
  std::vector<float> out_pos_;
  std::vector<float> out_norm_;
  std::vector<float> out_col_;
  std::vector<uint32_t> out_idx_;

  // Indexed compacted buffers (when indexed=true)
  std::vector<float> idx_pos_;
  std::vector<float> idx_norm_;
  std::vector<float> idx_col_;

  AOBaker ao_baker_;
  MeshDesc desc_{};
  bool record_sprigs_ = false;
};

}  // namespace river
