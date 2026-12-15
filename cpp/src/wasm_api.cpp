#include "river_types.hpp"
#include "world_math.hpp"

namespace river {
const MeshDesc& build_specimen(int species_id, bool detail);
const MeshDesc& build_prop(int prop_id, uint32_t seed, float ground_slope, bool indexed);
}  // namespace river

extern "C" {

RIVER_API(void, wasm_init_world)() {
  river::init_world_tables();
}

RIVER_API(void, wasm_clear_zones)() {
  river::clear_zones();
}

RIVER_API(void, wasm_add_zone)(double s, double v, double r, double lift, double top) {
  river::add_zone(s, v, r, lift, top);
}

RIVER_API(double, wasm_height_at)(double s, double v) {
  return river::height_at(s, v);
}

RIVER_API(const river::MeshDesc*, wasm_build_terrain_chunk)(int quality_high, int r0, int r1) {
  return &river::build_terrain_chunk(quality_high != 0, r0, r1);
}

RIVER_API(const river::ScatterDesc*, wasm_scatter)(int quality_high, double s_min, double s_max) {
  return &river::build_scatter(quality_high != 0, s_min, s_max);
}

RIVER_API(const river::MeshDesc*, wasm_build_specimen)(int species_id, int detailed) {
  return &river::build_specimen(species_id, detailed != 0);
}

RIVER_API(const river::MeshDesc*, wasm_build_prop)(int prop_id, uint32_t seed, float ground_slope, int indexed) {
  return &river::build_prop(prop_id, seed, ground_slope, indexed != 0);
}

}  // extern "C"
