#pragma once

#include <cstdint>
#include <vector>
#include "river_types.hpp"

namespace river {

// Deterministic RNG (mulberry32), matches src/scene/math.ts exactly
struct Rng {
  uint32_t state;
  explicit constexpr Rng(uint32_t seed) : state(seed) {}
  double next() {
    state += 0x6d2b79f5u;
    uint32_t t = state;
    t = (t ^ (t >> 15)) * (t | 1u);
    t ^= t + (t ^ (t >> 7)) * (t | 61u);
    return static_cast<double>(t ^ (t >> 14)) / 4294967296.0;
  }
  double uniform(double a, double b) { return a + (b - a) * next(); }
};

double clamp_d(double x, double a, double b);
double lerp_d(double a, double b, double t);
double smoothstep_d(double e0, double e1, double x);

double noise2(double x, double y);
double fbm(double x, double y, int octaves = 5);
double ridged(double x, double y, int octaves = 5);

constexpr double S_MIN = -440.0;
double s_max();

struct RiverFrame {
  double x, z;
  double tx, tz;
  double rx, rz;
};

void init_world_tables();
void clear_zones();
void add_zone(double s, double v, double r, double lift, double top);

RiverFrame frame_at(double s);
double water_level(double s);
double half_width(double s);
double river_depth(double s);
double floodplain(double s);
bool in_zone(double s, double v, double pad = 0.0);
double height_at(double s, double v);

const MeshDesc& build_terrain_chunk(bool quality_high, int r0, int r1);
const ScatterDesc& build_scatter(bool quality_high, double s_min, double s_max);

}  // namespace river
