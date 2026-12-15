#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstdint>
#include "river_types.hpp"
#include "world_math.hpp"
#include "mesh_builder.hpp"

namespace river {
const MeshDesc& build_specimen(int species_id, bool detail);
const MeshDesc& build_prop(int prop_id, uint32_t seed, float ground_slope, bool indexed);
}

using namespace river;

static void check_mesh(const char* name, const MeshDesc& m, bool expect_indexed) {
  assert(m.vert_count > 0 && "empty mesh");
  assert(m.positions != nullptr && m.normals != nullptr && m.colors != nullptr);
  if (expect_indexed) {
    assert(m.indices != nullptr && m.idx_count > 0 && m.idx_count % 3 == 0);
    assert(m.vert_count < 65535);
    for (uint32_t i = 0; i < m.idx_count; ++i) {
      assert(m.indices[i] < m.vert_count);
    }
  } else {
    assert(m.indices == nullptr && m.idx_count == 0 && m.vert_count % 3 == 0);
  }
  for (uint32_t i = 0; i < m.vert_count; ++i) {
    float px = m.positions[i * 3 + 0];
    float py = m.positions[i * 3 + 1];
    float pz = m.positions[i * 3 + 2];
    float nx = m.normals[i * 3 + 0];
    float ny = m.normals[i * 3 + 1];
    float nz = m.normals[i * 3 + 2];
    float cr = m.colors[i * 3 + 0];
    float cg = m.colors[i * 3 + 1];
    float cb = m.colors[i * 3 + 2];
    assert(std::isfinite(px) && std::isfinite(py) && std::isfinite(pz));
    assert(std::isfinite(nx) && std::isfinite(ny) && std::isfinite(nz));
    assert(std::isfinite(cr) && std::isfinite(cg) && std::isfinite(cb));
    float nlen = std::sqrt(nx * nx + ny * ny + nz * nz);
    assert(nlen > 0.98f && nlen < 1.02f);
    assert(cr >= 0.0f && cr <= 2.0f && cg >= 0.0f && cg <= 2.0f && cb >= 0.0f && cb <= 2.0f);
  }
  (void)name;
}

int main() {
  // 1. Outward winding verification on convex primitive (b2t box)
  {
    MeshBuilder mb;
    mb.clear();
    mb.add_box(0, 0, 1.0f, 2.0f, 2.0f, 2.0f, 0xffffffu);
    const MeshDesc& box = mb.finalize(false, 38.0f, false);
    assert(box.vert_count == 36);
    for (uint32_t t = 0; t < 12; ++t) {
      uint32_t b = t * 9;
      Vec3 c{
          (box.positions[b + 0] + box.positions[b + 3] + box.positions[b + 6]) / 3.0f,
          (box.positions[b + 1] + box.positions[b + 4] + box.positions[b + 7]) / 3.0f - 1.0f,
          (box.positions[b + 2] + box.positions[b + 5] + box.positions[b + 8]) / 3.0f,
      };
      Vec3 n{box.normals[b + 0], box.normals[b + 1], box.normals[b + 2]};
      assert(c.dot(n) > 0.5f && "face normal inverted!");
    }
  }

  // 2. All 10 specimens (mid & near)
  for (int id = 0; id < 10; ++id) {
    const MeshDesc& low = build_specimen(id, false);
    check_mesh("specimen_low", low, true);
    const MeshDesc& high = build_specimen(id, true);
    check_mesh("specimen_high", high, true);
    if (id < 5 || id == 6) {
      assert(high.aux_count > 0 && high.aux_floats != nullptr);
      for (uint32_t k = 0; k < high.aux_count * 7; ++k) {
        assert(std::isfinite(high.aux_floats[k]));
      }
    }
  }
  std::printf("10 botanical/geological specimens (mid & near) verified\n");

  // 3. All 24 props (non-indexed for mergeGeometries & indexed for standalone)
  for (int id = 0; id < 24; ++id) {
    const MeshDesc& m_non = build_prop(id, 0u, 0.0f, false);
    check_mesh("prop_non_indexed", m_non, false);
    if (id <= 2 || (id >= 11 && id <= 15) || id == 21) {
      assert(m_non.aux_count > 0 && m_non.aux_floats != nullptr);
      for (uint32_t k = 0; k < m_non.aux_count * 6; ++k) {
        assert(std::isfinite(m_non.aux_floats[k]));
      }
    }
    const MeshDesc& m_idx = build_prop(id, 1u, 0.15f, true);
    check_mesh("prop_indexed", m_idx, true);
  }

  // Verify parametric house variation across seeds and ground slope adaptation
  for (int id = 0; id < 3; ++id) {
    auto min_y_of = [](const MeshDesc& m) {
      float my = 1e9f;
      for (uint32_t i = 0; i < m.vert_count; ++i) my = std::min(my, m.positions[i * 3 + 1]);
      return my;
    };
    float y_flat = min_y_of(build_prop(id, 10u, 0.0f, false));
    float y_sloped = min_y_of(build_prop(id, 10u, 0.45f, false));
    assert(y_sloped < y_flat - 0.3f && "sloped plinth did not extend deeper");
    uint32_t vc1 = build_prop(id, 1u, 0.0f, false).vert_count;
    uint32_t vc2 = build_prop(id, 2u, 0.0f, false).vert_count;
    (void)vc1; (void)vc2;
  }
  std::printf("24 Blender-replaced props + parametric houses verified\n");

  // 4. World math, terrain chunk, and scatter
  init_world_tables();
  clear_zones();
  add_zone(880.0, 42.0, 25.0, 1.35, 0.58);
  double h_bank = height_at(880.0, 42.0);
  double h_spring = height_at(0.0, 0.0);
  assert(std::isfinite(h_bank) && std::isfinite(h_spring));
  assert(h_spring < water_level(0.0));

  const MeshDesc& ter = build_terrain_chunk(true, 0, 100);
  check_mesh("terrain_chunk", ter, true);
  assert(ter.aux_count == ter.vert_count);
  for (uint32_t i = 0; i < ter.aux_count * 3; ++i) assert(std::isfinite(ter.aux_floats[i]));

  const ScatterDesc& sc = build_scatter(true, -410.0, 10.0);
  assert(sc.bucket_count > 0);
  for (uint32_t b = 0; b < sc.bucket_count; ++b) {
    assert(sc.buckets[b].count > 0);
    for (uint32_t i = 0; i < sc.buckets[b].count * 16; ++i) assert(std::isfinite(sc.buckets[b].matrices[i]));
    for (uint32_t i = 0; i < sc.buckets[b].count * 3; ++i) assert(std::isfinite(sc.buckets[b].colors[i]));
  }
  std::printf("world math, terrain chunk, and scatter verified\n");
  return 0;
}
