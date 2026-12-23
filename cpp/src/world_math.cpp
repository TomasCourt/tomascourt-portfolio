#include "world_math.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <vector>

namespace river {

namespace {

inline float srgb_to_linear_f(float c) {
  return (c < 0.04045f) ? c * 0.0773993808f : std::pow(c * 0.9478672986f + 0.0521327014f, 2.4f);
}

inline Vec3 hex_col(uint32_t hex) {
  return {
      srgb_to_linear_f(static_cast<float>((hex >> 16) & 0xffu) / 255.0f),
      srgb_to_linear_f(static_cast<float>((hex >> 8) & 0xffu) / 255.0f),
      srgb_to_linear_f(static_cast<float>(hex & 0xffu) / 255.0f),
  };
}

/// Exact Three.js r0.187 Color.setHSL working-space RGB conversion.
float hue2rgb(float p, float q, float t) {
  if (t < 0.0f) t += 1.0f;
  if (t > 1.0f) t -= 1.0f;
  if (t < 1.0f / 6.0f) return p + (q - p) * 6.0f * t;
  if (t < 1.0f / 2.0f) return q;
  if (t < 2.0f / 3.0f) return p + (q - p) * 6.0f * (2.0f / 3.0f - t);
  return p;
}

Vec3 set_hsl(float h, float s, float l) {
  h = h - std::floor(h);
  if (h < 0.0f) h += 1.0f;
  s = std::clamp(s, 0.0f, 1.0f);
  l = std::clamp(l, 0.0f, 1.0f);
  if (s == 0.0f) return {l, l, l};
  float p = l <= 0.5f ? l * (1.0f + s) : l + s - l * s;
  float q = 2.0f * l - p;
  return {
      hue2rgb(q, p, h + 1.0f / 3.0f),
      hue2rgb(q, p, h),
      hue2rgb(q, p, h - 1.0f / 3.0f),
  };
}

// ---------------------------------------------------------------------------
// Noise & River tables (matches src/scene/math.ts & src/scene/river.ts)

constexpr int8_t kGrad[8][2] = {
    {1, 1}, {-1, 1}, {1, -1}, {-1, -1},
    {1, 0}, {-1, 0}, {0, 1},  {0, -1},
};

uint8_t g_perm[512];
bool g_tables_ready = false;

constexpr double kF2 = 0.36602540378443864676;  // 0.5 * (sqrt(3) - 1)
constexpr double kG2 = 0.21132486540518711775;  // (3 - sqrt(3)) / 6

struct Seg { double len; double turn; };
constexpr Seg kSegments[] = {
    {140, 0}, {160, 28}, {150, -40}, {130, 22}, {240, -24},
    {260, 34}, {260, -30}, {260, 22}, {240, -18}, {280, 30},
    {260, -26}, {260, 18}, {220, -8}, {700, 0},
};
constexpr double kSMax = 140 + 160 + 150 + 130 + 240 + 260 + 260 + 260 + 240 + 280 + 260 + 260 + 220 + 700;
constexpr double kStep = 1.0;
constexpr int kCount = 3451;  // round((kSMax - S_MIN) / kStep) + 1 = 3450 + 1

std::vector<double> g_px;
std::vector<double> g_pz;
std::vector<double> g_hd;
std::vector<Zone> g_zones;

struct Key { double s; double v; };

double keyed(const Key* keys, int n, double s, bool ease = true) {
  if (s <= keys[0].s) return keys[0].v;
  if (s >= keys[n - 1].s) return keys[n - 1].v;
  int lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    int mid = (lo + hi) >> 1;
    if (keys[mid].s <= s) lo = mid;
    else hi = mid;
  }
  double t = (s - keys[lo].s) / (keys[hi].s - keys[lo].s);
  if (ease) t = t * t * (3.0 - 2.0 * t);
  return keys[lo].v + (keys[hi].v - keys[lo].v) * t;
}

constexpr Key kWater[] = {
    {S_MIN, 241}, {0, 241}, {45, 240}, {110, 236}, {168, 228}, {184, 203},
    {292, 190}, {308, 161}, {424, 143}, {438, 121}, {580, 93}, {710, 83},
    {960, 69}, {1210, 56}, {1460, 45}, {1600, 39}, {1840, 31}, {2120, 22},
    {2380, 14}, {2640, 6.5}, {2800, 1.8}, {2900, 0.35}, {2930, 0.3},
    {2990, -1.5}, {kSMax, -1.5},
};
constexpr Key kWidth[] = {
    {S_MIN, 0}, {-12, 0}, {-4, 9}, {25, 13}, {55, 10}, {95, 5.2}, {300, 4.4},
    {580, 5.5}, {700, 9}, {1000, 13}, {1460, 18}, {1600, 22}, {1840, 26},
    {2380, 34}, {2640, 46}, {2780, 82}, {2880, 170}, {2960, 420},
};
constexpr Key kDepth[] = {{0, 1.4}, {600, 2}, {1600, 3}, {2600, 4}};
constexpr Key kPlain[] = {
    {S_MIN, 4}, {0, 6}, {100, 9}, {300, 10}, {560, 12}, {650, 24}, {710, 44},
    {1600, 44}, {1840, 30}, {2120, 36}, {2380, 52}, {2640, 40}, {2860, 12},
};
constexpr Key kHills[] = {
    {S_MIN, 120}, {-20, 110}, {10, 92}, {120, 96}, {320, 100}, {560, 86},
    {700, 64}, {1600, 54}, {2400, 46}, {2640, 38}, {2900, 10},
};
constexpr Key kBank[] = {
    {S_MIN, 150}, {0, 150}, {120, 135}, {200, 125}, {560, 108}, {700, 88}, {2640, 96},
};

constexpr double kHalfSpan = 180.0;
constexpr double kWideSpan = 480.0;
constexpr double kTerrainEnd = 3010.0;
constexpr double kLip = 1.2;

double stretch(double v, double s) {
  double k = 1.0 - smoothstep_d(-30.0, 135.0, s);
  double a = std::fabs(v);
  if (k <= 0.0 || a <= 60.0) return v;
  double f = 1.0 + k * ((kWideSpan - 60.0) / (kHalfSpan - 60.0) - 1.0);
  double sign = v < 0.0 ? -1.0 : (v > 0.0 ? 1.0 : 0.0);
  return sign * (60.0 + (a - 60.0) * f);
}

std::vector<double> lateral_columns(bool quality_high) {
  double k = quality_high ? 1.0 : 1.5;
  std::vector<double> half;
  double v = 0.0;
  while (v < kHalfSpan) {
    // Tighter outer columns prevent 31m stretched triangles on #top canyon walls (still zero T-junctions globally)
    double step = (v < 12.0 ? 0.95 : v < 50.0 ? 1.9 : v < 105.0 ? 2.8 : 3.2) * k;
    v = std::min(kHalfSpan, v + step);
    half.push_back(v);
  }
  std::vector<double> cols;
  cols.reserve(half.size() * 2 + 1);
  for (int i = static_cast<int>(half.size()) - 1; i >= 0; --i) cols.push_back(-half[i]);
  cols.push_back(0.0);
  for (double x : half) cols.push_back(x);
  return cols;
}

Vec3 ground_color(double s, double x, double z, double h, double slope) {
  static const Vec3 c_sand = hex_col(0xc8b48cu);
  static const Vec3 c_mud = hex_col(0x6d5c48u);
  static const Vec3 c_grass = hex_col(0x748750u);
  static const Vec3 c_lush = hex_col(0x4d6e45u);
  static const Vec3 c_dry = hex_col(0x9b9158u);
  static const Vec3 c_forest = hex_col(0x344e27u);
  static const Vec3 c_rock = hex_col(0x7c7068u);
  static const Vec3 c_andes = hex_col(0x997766u);
  static const Vec3 c_dark_rock = hex_col(0x534d57u);
  static const Vec3 c_snow = hex_col(0xeef2f7u);

  double w = water_level(s);
  double above = h - w;
  double n = fbm(x * 0.02, z * 0.02, 3);
  double n2 = fbm(x * 0.004 + 9.1, z * 0.004 - 3.3, 3);
  double scrub = fbm(x * 0.011 - 4.3, z * 0.011 + 6.7, 3);

  Vec3 out = lerp3(c_grass, c_lush, static_cast<float>(smoothstep_d(-0.3, 0.5, n2)));
  out = lerp3(out, c_dry, static_cast<float>(smoothstep_d(25.0, 110.0, above + n * 30.0) * 0.8));
  out = lerp3(out, c_forest, static_cast<float>(smoothstep_d(0.08, 0.52, n * 0.65 + scrub * 0.5) * 0.68));

  double coast = smoothstep_d(1870.0, 2590.0, s);
  out = lerp3(out, c_dry, static_cast<float>(0.32 * smoothstep_d(450.0, 930.0, s) * (1.0 - coast)));
  out = lerp3(out, c_lush, static_cast<float>(coast * (0.24 + 0.17 * n2)));

  double andes = 1.0 - smoothstep_d(380.0, 700.0, s);
  Vec3 stone = lerp3(c_rock, c_andes, static_cast<float>(smoothstep_d(-0.2, 0.6, n2)));
  double rockiness = std::max(smoothstep_d(0.42, 0.68, slope), andes * smoothstep_d(20.0, 70.0, above) * 0.85);
  out = lerp3(out, stone, static_cast<float>(rockiness));
  out = lerp3(out, c_dark_rock, static_cast<float>(smoothstep_d(0.75, 0.95, slope) * 0.6));

  if (above < 2.2) {
    Vec3 tmp2 = lerp3(c_mud, c_sand, static_cast<float>(smoothstep_d(600.0, 1200.0, s) * 0.75));
    out = lerp3(out, tmp2, static_cast<float>(1.0 - smoothstep_d(0.4, 2.2, above)));
  }
  if (s > 2600.0 && h < 3.5 && h > -3.0) {
    out = lerp3(out, c_sand, static_cast<float>(smoothstep_d(2600.0, 2760.0, s) * (1.0 - smoothstep_d(1.5, 3.5, h))));
  }

  double snow_line = 322.0 + n * 34.0 + n2 * 18.0;
  double snow = smoothstep_d(snow_line, snow_line + 31.0, h) * (1.0 - smoothstep_d(0.52, 0.86, slope));
  out = lerp3(out, c_snow, static_cast<float>(snow));

  double v = 0.92 + 0.16 * (n * 0.5 + 0.5);
  double patch = fbm(x * 0.085, z * 0.085, 2);
  float mult = static_cast<float>(v * (1.0 + 0.24 * patch) * (1.0 - 0.4 * (1.0 - smoothstep_d(0.02, 0.76, above))));
  return out * mult;
}

// Persistent terrain output buffers
std::vector<float> g_ter_pos;
std::vector<float> g_ter_col;
std::vector<float> g_ter_norm;
std::vector<float> g_ter_biome;
std::vector<uint32_t> g_ter_idx;
MeshDesc g_ter_desc{};

// Persistent scatter output buffers (0..9 specimens + 10 shade)
struct ScatterStore {
  std::vector<float> mats;
  std::vector<float> cols;
};
std::array<ScatterStore, 11> g_scatter_stores;
std::vector<ScatterBucketDesc> g_scatter_descs;
ScatterDesc g_scatter_out{};

}  // namespace

double clamp_d(double x, double a, double b) { return std::min(b, std::max(a, x)); }
double lerp_d(double a, double b, double t) { return a + (b - a) * t; }
double smoothstep_d(double e0, double e1, double x) {
  double t = clamp_d((x - e0) / (e1 - e0), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

void init_world_tables() {
  if (g_tables_ready) return;
  g_tables_ready = true;

  Rng r(1729u);
  uint8_t p[256];
  for (int i = 0; i < 256; ++i) p[i] = static_cast<uint8_t>(i);
  for (int i = 255; i > 0; --i) {
    int j = static_cast<int>(std::floor(r.next() * (i + 1)));
    std::swap(p[i], p[j]);
  }
  for (int i = 0; i < 512; ++i) g_perm[i] = p[i & 255];

  g_px.resize(kCount);
  g_pz.resize(kCount);
  g_hd.resize(kCount);
  int i0 = static_cast<int>(std::llround(-S_MIN / kStep));
  for (int i = 0; i <= i0; ++i) {
    double s = S_MIN + i * kStep;
    g_px[i] = 0.0;
    g_pz[i] = -s;
    g_hd[i] = 0.0;
  }
  double x = 0.0, z = 0.0, theta = 0.0;
  int i = i0;
  for (const auto& seg : kSegments) {
    int steps = static_cast<int>(std::llround(seg.len / kStep));
    double d_theta = ((seg.turn * PI_D) / 180.0) / static_cast<double>(steps);
    for (int k = 0; k < steps && i < kCount - 1; ++k) {
      theta += d_theta * 0.5;
      x += std::sin(theta) * kStep;
      z += -std::cos(theta) * kStep;
      theta += d_theta * 0.5;
      ++i;
      g_px[i] = x;
      g_pz[i] = z;
      g_hd[i] = theta;
    }
  }
}

double noise2(double x, double y) {
  init_world_tables();
  double s = (x + y) * kF2;
  int i = static_cast<int>(std::floor(x + s));
  int j = static_cast<int>(std::floor(y + s));
  double t = (i + j) * kG2;
  double x0 = x - (i - t);
  double y0 = y - (j - t);
  int i1 = x0 > y0 ? 1 : 0;
  int j1 = x0 > y0 ? 0 : 1;
  double x1 = x0 - i1 + kG2;
  double y1 = y0 - j1 + kG2;
  double x2 = x0 - 1.0 + 2.0 * kG2;
  double y2 = y0 - 1.0 + 2.0 * kG2;
  int ii = i & 255;
  int jj = j & 255;
  double n = 0.0;
  double tt = 0.5 - x0 * x0 - y0 * y0;
  if (tt > 0.0) {
    const int8_t* g = kGrad[g_perm[ii + g_perm[jj]] & 7];
    tt *= tt;
    n += tt * tt * (g[0] * x0 + g[1] * y0);
  }
  tt = 0.5 - x1 * x1 - y1 * y1;
  if (tt > 0.0) {
    const int8_t* g = kGrad[g_perm[ii + i1 + g_perm[jj + j1]] & 7];
    tt *= tt;
    n += tt * tt * (g[0] * x1 + g[1] * y1);
  }
  tt = 0.5 - x2 * x2 - y2 * y2;
  if (tt > 0.0) {
    const int8_t* g = kGrad[g_perm[ii + 1 + g_perm[jj + 1]] & 7];
    tt *= tt;
    n += tt * tt * (g[0] * x2 + g[1] * y2);
  }
  return 70.0 * n;
}

double fbm(double x, double y, int octaves) {
  double sum = 0.0, amp = 0.5, freq = 1.0, norm = 0.0;
  for (int o = 0; o < octaves; ++o) {
    sum += amp * noise2(x * freq, y * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

double ridged(double x, double y, int octaves) {
  double sum = 0.0, amp = 0.5, freq = 1.0, norm = 0.0;
  for (int o = 0; o < octaves; ++o) {
    double n = 1.0 - std::fabs(noise2(x * freq, y * freq));
    sum += amp * n * n;
    norm += amp;
    amp *= 0.5;
    freq *= 2.1;
  }
  return sum / norm;
}

double s_max() { return kSMax; }

void clear_zones() { g_zones.clear(); }
void add_zone(double s, double v, double r, double lift, double top) {
  g_zones.push_back({s, v, r, lift, top});
}

RiverFrame frame_at(double s) {
  init_world_tables();
  double f = clamp_d((s - S_MIN) / kStep, 0.0, static_cast<double>(kCount) - 1.0001);
  int i = static_cast<int>(std::floor(f));
  double t = f - i;
  double th = lerp_d(g_hd[i], g_hd[i + 1], t);
  double tx = std::sin(th);
  double tz = -std::cos(th);
  return {lerp_d(g_px[i], g_px[i + 1], t), lerp_d(g_pz[i], g_pz[i + 1], t), tx, tz, -tz, tx};
}

double water_level(double s) { return keyed(kWater, std::size(kWater), s, false); }
double half_width(double s) {
  double base = keyed(kWidth, std::size(kWidth), s);
  double amp = std::min(1.8, base * 0.085) * (1.0 - smoothstep_d(2560.0, 2730.0, s));
  return base + amp * (0.65 * std::sin(s * 0.087) + 0.35 * std::sin(s * 0.21));
}
double river_depth(double s) { return keyed(kDepth, std::size(kDepth), s); }
double floodplain(double s) { return keyed(kPlain, std::size(kPlain), s); }

bool in_zone(double s, double v, double pad) {
  for (const auto& zn : g_zones) {
    double ds = s - zn.s;
    double dv = v - zn.v;
    double rp = zn.r + pad;
    if (ds * ds + dv * dv < rp * rp) return true;
  }
  return false;
}

double height_at(double s, double v) {
  RiverFrame f = frame_at(s);
  double x = f.x + f.rx * v;
  double z = f.z + f.rz * v;
  double w = water_level(s);
  double side = v < 0.0 ? -1.0 : 1.0;
  double r = half_width(s) + smoothstep_d(12.0, 80.0, s) * (1.0 - smoothstep_d(2500.0, 2690.0, s)) *
      (0.62 * std::sin(s * 0.37 + side * 1.45) + 0.35 * std::sin(s * 0.69 + side * 3.85));
  double a = std::fabs(v);
  double h = 0.0;
  if (a < r) {
    double k = a / r;
    h = w - 0.35 - river_depth(s) * (1.0 - k * k);
  } else {
    double d = a - r;
    double p = floodplain(s);
    double hh = keyed(kHills, std::size(kHills), s);
    double bw = keyed(kBank, std::size(kBank), s);
    double plain = w + kLip * smoothstep_d(0.0, 2.5, d) + 0.8 * smoothstep_d(4.0, p + 6.0, d);
    double alpine = 1.0 - smoothstep_d(10.0, 175.0, s);
    double sign_v = v < 0.0 ? -1.0 : (v > 0.0 ? 1.0 : 0.0);
    double shelf = alpine * (15.0 + 10.0 * std::sin(s * 0.034 + sign_v));
    double far = std::max(0.0, d - p - shelf);
    double tier1 = hh * smoothstep_d(0.0, bw, far);
    double tier2 = hh * 0.95 * smoothstep_d(bw * 0.8, bw * 2.7, far);
    double warp = fbm(x * 0.009, z * 0.007, 2);
    double ridge = ridged(x * 0.0032 + 11.3 + warp * 0.17, z * 0.0032 - 4.1 - warp * 0.11, 4);
    double ravine = std::max(0.0, 1.0 - std::fabs(std::sin(s * 0.077 + warp * 2.0 + v * 0.017)) * 3.0);
    double rough = fbm(x * 0.006, z * 0.006, 5);
    double bank_fade = smoothstep_d(0.0, 6.0, d);
    h = plain +
        (fbm(x * 0.119, z * 0.119, 2) * 0.34 + fbm(x * 0.038, z * 0.045, 2) * 0.48) * smoothstep_d(0.4, 4.0, d) +
        (ridged(x * 0.042, z * 0.051, 2) - 0.5) * smoothstep_d(6.0, 38.0, far) * 3.7 +
        (tier1 + tier2) * (0.7 + 0.6 * ridge - 0.115 * ravine * ravine) * (1.0 - alpine * 0.39) +
        rough * (1.0 + (tier1 + tier2) * 0.26) * bank_fade +
        fbm(x * 0.03, z * 0.03, 3) * 0.55 * bank_fade;
  }
  if (s < -10.0) {
    double rise = smoothstep_d(-10.0, -380.0, s);
    double pass = 0.12 + 0.59 * smoothstep_d(24.0, 225.0, std::fabs(v + 32.0 * std::sin(s * 0.014)));
    h += rise * pass * (150.0 + ridged(x * 0.004 + 3.7, z * 0.004, 5) * 190.0);
  }
  if (s < -105.0) {
    double crest = std::max({0.0, 1.0 - std::fabs(v + 63.0) / 106.0, 0.82 - std::fabs(v - 82.0) / 85.0});
    h += smoothstep_d(-105.0, -378.0, s) * crest * (82.0 + 58.0 * ridged(x * 0.018, z * 0.016, 3));
  }
  if (a > r + 0.5) {
    for (const auto& zn : g_zones) {
      double ds = s - zn.s;
      double dv = v - zn.v;
      double dist = std::sqrt(ds * ds + dv * dv);
      if (dist < zn.r) {
        double top = zn.top > 0.0 ? zn.top : 0.55;
        double t = 1.0 - smoothstep_d(zn.r * top, zn.r, dist);
        double target = water_level(zn.s) + zn.lift;
        h = lerp_d(h, target, t * smoothstep_d(r + 0.5, r + 3.0, a));
      }
    }
  }
  double seaward = smoothstep_d(2560.0, 2720.0, s);
  if (seaward > 0.0) h = lerp_d(h, -12.0, smoothstep_d(118.0, kHalfSpan - 6.0, a) * seaward);
  return h;
}

const MeshDesc& build_terrain_chunk(bool quality_high, int r0, int r1) {
  init_world_tables();
  std::vector<double> cols = lateral_columns(quality_high);
  int nc = static_cast<int>(cols.size());
  double step_s = quality_high ? 1.86 : 3.1;
  int nr = r1 - r0 + 1;

  std::vector<double> hs((nr + 2) * nc);
  std::vector<double> vs((nr + 2) * nc);
  std::vector<double> ss(nr + 2);
  for (int rr = -1; rr <= nr; ++rr) {
    double s = S_MIN + (r0 + rr) * step_s;
    ss[rr + 1] = s;
    RiverFrame f = frame_at(s);
    double wl = water_level(s);
    for (int c = 0; c < nc; ++c) {
      double v = stretch(cols[c], s);
      vs[(rr + 1) * nc + c] = v;
      double h = height_at(s, v);
      double x = f.x + f.rx * v;
      double z = f.z + f.rz * v;

      // Broad mossy spring amphitheater shelf at #top (s = -24..+6) without steep dark wing hollows
      if (s > -26.0 && s < 8.0 && std::fabs(v) < 24.0) {
        double ds = (s + 7.5) / 13.5;
        double dv = v / 12.5;
        double d2 = ds * ds + dv * dv;
        double basin_mask = 1.0 - smoothstep_d(0.35, 1.55, d2);
        double shelf_n = fbm(x * 0.14 + 3.4, z * 0.14 - 1.9, 2);
        double target_h = wl - 0.85 + smoothstep_d(-4.0, -18.0, s) * 1.1 + shelf_n * 0.45;
        h = lerp_d(h, target_h, basin_mask * 0.65);
      }

      // Carve layered basalt/granite bedding strata along #contacto lighthouse headland face (s=2675..2800, v>28)
      if (s > 2675.0 && s < 2805.0 && v > 28.0 && v < 102.0) {
        double m_s = smoothstep_d(2675.0, 2698.0, s) * (1.0 - smoothstep_d(2775.0, 2805.0, s));
        double m_v = smoothstep_d(28.0, 42.0, v) * (1.0 - smoothstep_d(88.0, 102.0, v));
        double face_m = m_s * m_v * smoothstep_d(0.8, 4.5, h - wl) * (1.0 - smoothstep_d(15.5, 18.8, h - wl));
        if (face_m > 0.001) {
          double crag = ridged(x * 0.055 + 2.1, z * 0.055 - 4.3, 3) - 0.5;
          double strata = std::sin(h * 1.15 + fbm(x * 0.04, z * 0.04, 2) * 2.6);
          h += face_m * (crag * 3.1 + strata * 0.72);
        }
      }

      hs[(rr + 1) * nc + c] = h;
    }
  }

  // Nyquist-safe lateral smoothing on high stretched #top canyon ridges (reduces sawtooth triangle sparkles)
  std::vector<double> hs_smooth = hs;
  for (int rr = 0; rr < nr; ++rr) {
    double s = ss[rr + 1];
    if (s >= 180.0) continue;
    double w_canyon = 1.0 - smoothstep_d(80.0, 180.0, s);
    for (int c = 1; c < nc - 1; ++c) {
      double av = std::fabs(vs[(rr + 1) * nc + c]);
      if (av < 52.0) continue;
      double w = w_canyon * smoothstep_d(52.0, 95.0, av) * 0.34;
      double avg = 0.25 * (hs[(rr + 1) * nc + c - 1] + hs[(rr + 1) * nc + c + 1] +
                           hs[rr * nc + c] + hs[(rr + 2) * nc + c]);
      hs_smooth[(rr + 1) * nc + c] = lerp_d(hs[(rr + 1) * nc + c], avg, w);
    }
  }
  hs.swap(hs_smooth);

  g_ter_pos.resize(nr * nc * 3);
  g_ter_col.resize(nr * nc * 3);
  g_ter_norm.resize(nr * nc * 3);
  g_ter_biome.resize(nr * nc * 4);

  for (int rr = 0; rr < nr; ++rr) {
    double s = ss[rr + 1];
    RiverFrame f = frame_at(s);
    double wl = water_level(s);
    for (int c = 0; c < nc; ++c) {
      double v = vs[(rr + 1) * nc + c];
      double h = hs[(rr + 1) * nc + c];
      double x = f.x + f.rx * v;
      double z = f.z + f.rz * v;
      int idx = (rr * nc + c) * 3;
      g_ter_pos[idx + 0] = static_cast<float>(x);
      g_ter_pos[idx + 1] = static_cast<float>(h);
      g_ter_pos[idx + 2] = static_cast<float>(z);

      int cl = std::max(0, c - 1), cr = std::min(nc - 1, c + 1);
      double dv = (hs[(rr + 1) * nc + cr] - hs[(rr + 1) * nc + cl]) /
                  std::max(0.001, vs[(rr + 1) * nc + cr] - vs[(rr + 1) * nc + cl]);
      double ds = (hs[(rr + 2) * nc + c] - hs[rr * nc + c]) / (2.0 * step_s);
      double grad = std::sqrt(dv * dv + ds * ds);
      double inv = 1.0 / std::sqrt(1.0 + grad * grad);
      g_ter_norm[idx + 0] = static_cast<float>((-f.rx * dv - f.rz * ds) * inv);
      g_ter_norm[idx + 1] = static_cast<float>(inv);
      g_ter_norm[idx + 2] = static_cast<float>((-f.rz * dv + f.rx * ds) * inv);

      double slope = 1.0 - inv;
      double above = h - wl;
      double patch = fbm(x * 0.053, z * 0.053, 2);
      float* biome = &g_ter_biome[(rr * nc + c) * 4];
      biome[0] = static_cast<float>(1.0 - smoothstep_d(0.6, 3.3, above + patch * 0.85));
      biome[1] = static_cast<float>(std::max(
          smoothstep_d(0.08, 0.56, slope + patch * 0.11),
          (1.0 - smoothstep_d(400.0, 790.0, s)) * smoothstep_d(10.0, 53.0, above)));
      biome[2] = static_cast<float>(smoothstep_d(-0.17, 0.32, patch + 0.16 * (1.0 - smoothstep_d(350.0, 750.0, s))));

      // Height over the water: 0.2 is the surface, and each tenth half a metre
      biome[3] = static_cast<float>(std::clamp(0.2 + above * 0.2, 0.0, 1.0));

      Vec3 tmp = ground_color(s, x, z, h, lerp_d(slope, slope * 1.15, 0.5));
      // Blend wet basalt/granite coloration onto the carved #contacto headland face
      if (s > 2675.0 && s < 2805.0 && v > 32.0 && slope > 0.20) {
        static const Vec3 c_basalt = hex_col(0x3a3f48u);
        static const Vec3 c_granite = hex_col(0x565c66u);
        double basalt_w = smoothstep_d(2675.0, 2698.0, s) * (1.0 - smoothstep_d(2775.0, 2805.0, s)) *
                          smoothstep_d(32.0, 44.0, v) * smoothstep_d(0.20, 0.45, slope);
        double bn = fbm(x * 0.08, z * 0.08, 2) * 0.5 + 0.5;
        tmp = lerp3(tmp, lerp3(c_basalt, c_granite, static_cast<float>(bn)), static_cast<float>(basalt_w * 0.85));
      }
      double basin = (hs[(rr + 2) * nc + c] + hs[rr * nc + c] - 2.0 * h) / step_s;
      float occ = static_cast<float>(1.0 - 0.19 * smoothstep_d(0.0, 0.75, basin));
      g_ter_col[idx + 0] = tmp.x * occ;
      g_ter_col[idx + 1] = tmp.y * occ;
      g_ter_col[idx + 2] = tmp.z * occ;
    }
  }

  g_ter_idx.clear();
  g_ter_idx.reserve((nr - 1) * (nc - 1) * 6);
  for (int rr = 0; rr < nr - 1; ++rr) {
    for (int c = 0; c < nc - 1; ++c) {
      uint32_t a = static_cast<uint32_t>(rr * nc + c);
      uint32_t b = a + 1;
      uint32_t d = a + nc;
      uint32_t e = d + 1;
      if ((rr + c) % 2 == 0) {
        g_ter_idx.push_back(a); g_ter_idx.push_back(b); g_ter_idx.push_back(d);
        g_ter_idx.push_back(b); g_ter_idx.push_back(e); g_ter_idx.push_back(d);
      } else {
        g_ter_idx.push_back(a); g_ter_idx.push_back(e); g_ter_idx.push_back(d);
        g_ter_idx.push_back(a); g_ter_idx.push_back(b); g_ter_idx.push_back(e);
      }
    }
  }

  g_ter_desc.positions = g_ter_pos.data();
  g_ter_desc.normals = g_ter_norm.data();
  g_ter_desc.colors = g_ter_col.data();
  g_ter_desc.indices = g_ter_idx.data();
  g_ter_desc.vert_count = static_cast<uint32_t>(nr * nc);
  g_ter_desc.idx_count = static_cast<uint32_t>(g_ter_idx.size());
  g_ter_desc.aux_floats = g_ter_biome.data();
  g_ter_desc.aux_count = static_cast<uint32_t>(nr * nc);
  return g_ter_desc;
}

const ScatterDesc& build_scatter(bool quality_high, double s_min, double s_max_band) {
  init_world_tables();
  for (auto& st : g_scatter_stores) {
    st.mats.clear();
    st.cols.clear();
  }
  double scale = quality_high ? 1.0 : 0.4;
  Rng r(4242u + static_cast<uint32_t>(std::floor(s_min)));

  auto slope_at = [](double s, double v, double h) {
    double hx = height_at(s, v + 1.5) - h;
    double hz = height_at(s + 1.5, v) - h;
    return std::sqrt(hx * hx + hz * hz) / 1.5;
  };

  auto place = [&](int key_id, double s, double v, double h, double size, Vec3 tint, double slope = 0.0) {
    RiverFrame f = frame_at(s);
    double x = f.x + f.rx * v;
    double z = f.z + f.rz * v;
    double sink = (key_id == 5) ? (0.52 + slope * 0.48) : (0.65 + slope * 0.48);
    Vec3 rot{0.0f, 0.0f, 0.0f};
    if (key_id == 5) {
      rot.x = static_cast<float>(r.next() * 0.6);
      rot.y = static_cast<float>(r.next() * TAU_F);
      rot.z = static_cast<float>(r.next() * 0.6);
    } else {
      rot.y = static_cast<float>(r.next() * TAU_F);
    }
    Vec3 sc{
        static_cast<float>(size * (0.79 + 0.48 * r.next())),
        static_cast<float>(size * (0.8 + 0.54 * r.next())),
        static_cast<float>(size),
    };
    Mat4 m = Mat4::trs_xyz({static_cast<float>(x), static_cast<float>(h - sink * size), static_cast<float>(z)}, rot, sc);
    auto& st = g_scatter_stores[key_id];
    for (int i = 0; i < 16; ++i) st.mats.push_back(m.m[i]);

    float weight = key_id == 5 ? 0.54f : key_id == 3 ? 0.44f : 0.32f;
    st.cols.push_back(1.0f + (tint.x - 1.0f) * weight);
    st.cols.push_back(1.0f + (tint.y - 1.0f) * weight);
    st.cols.push_back(1.0f + (tint.z - 1.0f) * weight);

    if (key_id != 8 && key_id != 9 && key_id != 7 && slope < 0.72 && std::fabs(v) < 120.0) {
      double k = (key_id == 5 || key_id == 6) ? 1.12 : 2.45;
      double dhds = (height_at(s + 1.2, v) - height_at(s - 1.2, v)) / 2.4;
      double dhdv = (height_at(s, v + 1.2) - height_at(s, v - 1.2)) / 2.4;
      double gx = -f.rx * dhdv - f.tx * dhds;
      double gz = -f.rz * dhdv - f.tz * dhds;
      float rx = static_cast<float>(std::clamp(std::atan(gz), -0.6, 0.6));
      float rz = static_cast<float>(std::clamp(-std::atan(gx), -0.6, 0.6));
      Mat4 ms = Mat4::trs_xyz(
          {static_cast<float>(x), static_cast<float>(h + 0.08), static_cast<float>(z)},
          {rx, 0.0f, rz},
          {static_cast<float>(k * size), 1.0f, static_cast<float>(k * size * 0.85)});
      auto& sh = g_scatter_stores[10];
      for (int i = 0; i < 16; ++i) sh.mats.push_back(ms.m[i]);
      sh.cols.push_back(1.0f); sh.cols.push_back(1.0f); sh.cols.push_back(1.0f);
    }
  };

  auto can_place_tree = [&](double ts, double tv, double& out_h, double& out_slope, double& out_snow, double& out_andes) -> bool {
    double tr_w = half_width(ts);
    if (ts > 560.0 && std::fabs(tv) < tr_w + 8.0 + (ts > 1700.0 ? 6.0 : 0.0)) return false;
    if (ts > -95.0 && ts < 150.0 && std::fabs(tv) < tr_w + 15.0) return false;
    if (in_zone(ts, tv, 3.0)) return false;
    out_h = height_at(ts, tv);
    double twl = water_level(ts);
    double above = out_h - twl;
    if (above < 0.9 || out_h < 1.2) return false;
    // Keep foreground hill crests clear of pin-stuck trees; favor terraces, saddles & gullies
    double max_above = ts > 400.0 ? 44.0 : 54.0;
    if (above > max_above) return false;
    out_slope = slope_at(ts, tv, out_h);
    if (out_slope > (above > 22.0 ? 0.56 : 0.65)) return false;
    out_snow = smoothstep_d(320.0, 360.0, out_h);
    if (out_snow > 0.20) return false;
    out_andes = 1.0 - smoothstep_d(420.0, 760.0, ts);
    return true;
  };

  auto emit_tree = [&](double ts, double tv, double th, double tslope, double tandes, double size_mul) {
    double tabove = th - water_level(ts);
    bool use_pine = tandes > 0.58 ? r.next() < 0.94 : (tandes > 0.35 || tabove > 32.0) ? r.next() < 0.80 : r.next() < 0.46;
    if (use_pine) {
      float hv = static_cast<float>(0.30 + r.next() * 0.06);
      float sv = static_cast<float>(0.42 + r.next() * 0.22);
      float lv = static_cast<float>(0.34 + r.next() * 0.16);
      Vec3 c = set_hsl(hv, sv, lv) * 1.05f;
      int id = (tandes > 0.62 && r.next() < 0.28) ? 1 : 0;  // araucaria : pines
      place(id, ts, tv, th, (0.72 + r.next() * 0.72) * size_mul, c, tslope);
    } else {
      float hv = static_cast<float>(0.20 + r.next() * 0.10);
      float sv = static_cast<float>(0.48 + r.next() * 0.20);
      float lv = static_cast<float>(0.34 + r.next() * 0.16);
      Vec3 c = set_hsl(hv, sv, lv) * 1.05f;
      int id = (tabove < 4.5 && ts < 1650.0) ? 3 : (r.next() < 0.5 ? 4 : 2);  // poplar : peumo : leafy
      place(id, ts, tv, th, (0.68 + r.next() * 0.68) * size_mul, c, tslope);
    }
  };

  int attempts = static_cast<int>(std::llround(7400.0 * scale * (s_max_band - s_min) / (2880.0 - S_MIN - 30.0)));
  for (int k = 0; k < attempts; ++k) {
    double s = s_min + r.next() * (s_max_band - s_min);
    double r_w = half_width(s);
    double side = r.next() < 0.5 ? -1.0 : 1.0;
    double max_reach = s > 560.0 ? std::min(115.0, kHalfSpan - r_w - 10.0) : kHalfSpan - r_w - 8.0;
    double v = side * (r_w + 1.5 + std::pow(r.next(), 2.15) * max_reach);
    double h = height_at(s, v);
    double wl = water_level(s);
    double above = h - wl;
    if (above < 0.9 || h < 1.2) continue;
    if (in_zone(s, v, 3.0)) continue;
    if (s > 560.0 && std::fabs(v) < r_w + 8.0 + (s > 1700.0 ? 6.0 : 0.0)) continue;
    if (s > -95.0 && s < 150.0 && std::fabs(v) < r_w + 15.0) continue;
    double slope = slope_at(s, v, h);
    if (slope > 1.1) continue;
    RiverFrame f = frame_at(s);
    double x = f.x + f.rx * v;
    double z = f.z + f.rz * v;
    double stand = fbm(x * 0.0115 + 2.1, z * 0.0115 - 7.7, 3);
    double clump = fbm(x * 0.032 - 4.7, z * 0.032 + 5.3, 2);
    double snow = smoothstep_d(320.0, 360.0, h);
    double andes = 1.0 - smoothstep_d(420.0, 760.0, s);
    double roll = r.next();

    if (snow <= 0.08 && above <= 44.0 && slope <= 0.64 && h <= 300.0 &&
        roll < 0.14 + andes * 0.22 + smoothstep_d(0.28, 0.58, slope) * 0.18) {
      bool near = above < 6.0;
      double size = 0.5 + r.next() * (near ? 1.6 : 2.6) + andes * r.next() * 1.6;
      float h_val = static_cast<float>(0.07 + r.next() * 0.03);
      float s_val = static_cast<float>(0.08 + andes * 0.12);
      float l_val = static_cast<float>(0.42 + r.next() * 0.16);
      place(5, s, v, h, size, set_hsl(h_val, s_val, l_val), slope);
      continue;
    }
    if (snow > 0.20 || slope > (above > 22.0 ? 0.56 : 0.65) || above > (s > 400.0 ? 44.0 : 54.0)) continue;

    // Slight preference for gullies/saddles over exposed hill crests
    double h_avg = 0.25 * (height_at(s + 5.0, v) + height_at(s - 5.0, v) + height_at(s, v + 5.0) + height_at(s, v - 5.0));
    double concavity_bonus = std::clamp((h_avg - h) * 0.08, -0.14, 0.16);
    double gallery_mod = fbm(s * 0.013 + 1.9, side * 2.3, 2);
    double riparian = (0.38 + 0.20 * gallery_mod) * (1.0 - smoothstep_d(2.5, 22.0, above));
    double ridge_clear = 0.38 * smoothstep_d(20.0, 46.0, above);
    double grove_score = stand * 0.85 + clump * 0.36 + riparian + concavity_bonus - ridge_clear;
    double keep = smoothstep_d(0.14, 0.34, grove_score);
    if (r.next() > keep) continue;

    // Solitude rule: validate companion spots BEFORE emitting so high-slope trees (>= 28m) NEVER appear alone!
    int want_buddies = quality_high ? (2 + static_cast<int>(r.next() * 2.0)) : (above > 26.0 ? 2 : 1);
    struct Cand { double s, v, h, slope, andes; };
    std::vector<Cand> buddies;
    buddies.reserve(want_buddies);
    for (int tries = 0; tries < want_buddies * 3 && static_cast<int>(buddies.size()) < want_buddies; ++tries) {
      double ang = r.next() * TAU_F;
      double rad = 2.6 + r.next() * 5.8;
      double cs = s + std::cos(ang) * rad;
      double cv = v + std::sin(ang) * rad;
      if (cs < s_min || cs >= s_max_band) continue;
      double ch, cslope, csnow, candes;
      if (!can_place_tree(cs, cv, ch, cslope, csnow, candes)) continue;
      buddies.push_back({cs, cv, ch, cslope, candes});
    }
    if (above > 26.0 && buddies.size() < 2) continue;

    emit_tree(s, v, h, slope, andes, 0.94 + r.next() * 0.32);
    for (const auto& b : buddies) {
      emit_tree(b.s, b.v, b.h, b.slope, b.andes, 0.66 + r.next() * 0.36);
    }
    if ((keep < 0.72 || above > 26.0) && r.next() < 0.65) {
      for (int u = 0; u < (above > 26.0 ? 2 : 1); ++u) {
        double us = s + (r.next() - 0.5) * 4.8;
        double uv = v + (r.next() - 0.5) * 4.8;
        if (us >= s_min && us < s_max_band && !in_zone(us, uv, 2.0)) {
          double uh = height_at(us, uv);
          if (uh - water_level(us) > 0.8 && slope_at(us, uv, uh) < 0.65) {
            float sc = static_cast<float>(0.78 + r.next() * 0.40);
            place(r.next() < 0.55 ? 6 : 8, us, uv, uh, 0.62 + r.next() * 0.68, {sc, sc, sc});
          }
        }
      }
    }
  }

  // Coherent riparian gallery stands + shoreline fern/shrub/rush clusters along the middle/lower river
  for (double s = std::max(140.0, s_min); s < std::min(2620.0, s_max_band); s += (12.0 + r.next() * 12.0) / scale) {
    double side = r.next() < 0.5 ? -1.0 : 1.0;
    if (fbm(s * 0.013 + 1.9, side * 2.3, 2) < 0.02) continue;
    int stand_n = quality_high ? (4 + static_cast<int>(r.next() * 3.0)) : (2 + static_cast<int>(r.next() * 2.0));
    for (int k = 0; k < stand_n; ++k) {
      double ts = s + (r.next() - 0.5) * 12.0;
      if (ts < s_min || ts >= s_max_band) continue;
      double tv = side * (half_width(ts) + 8.5 + r.next() * 14.5);
      double th, tslope, tsnow, tandes;
      if (!can_place_tree(ts, tv, th, tslope, tsnow, tandes)) continue;
      if (tslope > 0.52) continue;
      emit_tree(ts, tv, th, tslope, tandes, 0.78 + r.next() * 0.44);
      // Bank understory ferns, shrubs, grass, and rushes below the gallery edge
      for (int u = 0; u < (quality_high ? 2 : 1); ++u) {
        double us = ts + (r.next() - 0.5) * 3.8;
        double uv = side * (half_width(us) + 1.4 + r.next() * 5.4);
        if (us >= s_min && us < s_max_band && !in_zone(us, uv, 3.0)) {
          double uh = height_at(us, uv);
          if (uh - water_level(us) > 0.35 && slope_at(us, uv, uh) < 0.55) {
            float sc = static_cast<float>(0.74 + r.next() * 0.36);
            int uid = (uv * side < half_width(us) + 2.8) ? (r.next() < 0.45 ? 9 : 8) : (r.next() < 0.58 ? 6 : 8);
            place(uid, us, uv, uh, 0.58 + r.next() * 0.68, {sc, sc, sc});
          }
        }
      }
    }
  }

  // Lush shrub/grass clusters + framing backdrop trees around villages/stations/cinemas (clear sign & card sightlines)
  for (const auto& zn : g_zones) {
    if (zn.r > 36.0) continue;
    if (zn.s + zn.r + 16.0 < s_min || zn.s - zn.r - 16.0 >= s_max_band) continue;
    int margin_clusters = std::max(6, static_cast<int>(std::llround(20.0 * scale)));
    for (int m = 0; m < margin_clusters; ++m) {
      double ang = (2.0 * PI_D * m) / static_cast<double>(margin_clusters) + (r.next() - 0.5) * 0.40;
      double rad = zn.r + 0.6 + r.next() * 7.5;
      double cs = zn.s + std::cos(ang) * rad;
      double cv = zn.v + std::sin(ang) * rad;
      if (cs < s_min || cs >= s_max_band) continue;
      if (std::fabs(cv) < half_width(cs) + 2.0) continue;
      // Leave pier entrance + upstream harbor sign sightline corridor wide open
      if (std::fabs(cs - zn.s) < 6.0 && std::fabs(cv) < std::fabs(zn.v)) continue;
      if (cs < zn.s + 2.0 && cs > zn.s - 24.0 && std::fabs(cv) < std::fabs(zn.v) + 4.0) continue;
      if (in_zone(cs, cv, 0.25)) continue;
      double ch = height_at(cs, cv);
      if (ch - water_level(cs) < 0.65 || slope_at(cs, cv, ch) > 0.62) continue;
      int sub = quality_high ? (2 + static_cast<int>(r.next() * 3.0)) : 2;
      for (int j = 0; j < sub; ++j) {
        double ds = cs + (r.next() - 0.5) * 3.0;
        double dv = cv + (r.next() - 0.5) * 3.0;
        if (ds < s_min || ds >= s_max_band) continue;
        if (std::fabs(dv) < half_width(ds) + 1.6 || in_zone(ds, dv, 0.15)) continue;
        double dh = height_at(ds, dv);
        if (dh - water_level(ds) < 0.5 || slope_at(ds, dv, dh) > 0.65) continue;
        int id = (j == 0 && r.next() < 0.72) ? 6 : (j == 1 && r.next() < 0.16 ? 5 : 8);
        float sc = static_cast<float>(0.76 + r.next() * 0.42);
        double sz = (id == 5) ? (0.36 + r.next() * 0.42) : (0.64 + r.next() * 0.78);
        place(id, ds, dv, dh, sz, {sc, sc, sc});
      }
    }
    // Layered framing trees strictly behind & downstream of each village/station
    int frame_trees = quality_high ? 6 : 3;
    for (int ft = 0; ft < frame_trees; ++ft) {
      double f_ang = (PI_D * (0.15 + 0.70 * (static_cast<double>(ft) / std::max(1, frame_trees - 1))));
      double side_sign = zn.v >= 0.0 ? 1.0 : -1.0;
      double rad = zn.r + 6.0 + r.next() * 9.0;
      double ts = zn.s + std::cos(f_ang) * rad + 4.0;
      double tv = zn.v + side_sign * std::sin(f_ang) * rad;
      if (ts < s_min || ts >= s_max_band) continue;
      if (std::fabs(tv) < std::fabs(zn.v) + 2.0 && ts < zn.s + 10.0) continue;
      double th, tslope, tsnow, tandes;
      if (!can_place_tree(ts, tv, th, tslope, tsnow, tandes)) continue;
      emit_tree(ts, tv, th, tslope, tandes, 0.85 + r.next() * 0.35);
    }
  }

  // Lush riverbank sedge, reed & fern clusters softening shorelines across #job-didactate .. #proyectos
  for (double s = std::max(600.0, s_min); s < std::min(2460.0, s_max_band); s += (7.5 + r.next() * 6.5) / scale) {
    double side = r.next() < 0.5 ? -1.0 : 1.0;
    int clump_n = quality_high ? (4 + static_cast<int>(r.next() * 4.0)) : 3;
    for (int k = 0; k < clump_n; ++k) {
      double ts = s + (r.next() - 0.5) * 5.2;
      if (ts < s_min || ts >= s_max_band) continue;
      double tv = side * (half_width(ts) + 0.55 + r.next() * 3.8);
      if (in_zone(ts, tv, 2.2) || std::fabs(water_level(ts + 1.0) - water_level(ts)) > 0.25) continue;
      double th = height_at(ts, tv);
      if (th - water_level(ts) > 2.4 || slope_at(ts, tv, th) > 0.55) continue;
      int id = (tv * side < half_width(ts) + 2.1) ? (r.next() < 0.65 ? 9 : 8) : (r.next() < 0.45 ? 6 : 8);
      float sc = static_cast<float>(0.74 + r.next() * 0.36);
      place(id, ts, tv, th, 0.55 + r.next() * 0.72, {sc, sc, sc});
    }
  }

  for (double s = std::max(0.0, s_min); s < std::min(2640.0, s_max_band); s += 1.6 + r.next() * 6.0 / scale) {
    double side = r.next() < 0.5 ? 1.0 : -1.0;
    int n = 2 + static_cast<int>(std::floor(4.0 * r.next()));
    for (int k = 0; k < n; ++k) {
      double t = s + 0.72 * k;
      double v = side * (half_width(t) + r.next() * 2.4);
      if (in_zone(t, v, 1.0) || std::fabs(water_level(t + 1.0) - water_level(t)) > 0.25) continue;
      bool rock = k == 0 || t < 530.0;
      float sc = static_cast<float>(0.68 + 0.45 * r.next());
      place(rock ? 5 : 9, t, v, height_at(t, v), 0.42 + r.next() * 0.93, {sc, sc, sc});
    }
  }

  for (double s = std::max(s_min, -90.0); s < std::min(2670.0, s_max_band); s += (2.0 + 6.0 * r.next()) / scale) {
    double side = r.next() < 0.5 ? -1.0 : 1.0;
    for (int k = 0; k < 5; ++k) {
      double d = s + r.next() * 4.0;
      double v = side * (half_width(d) + 3.0 + 8.0 * r.next());
      if (in_zone(d, v, 1.0)) continue;
      double h = height_at(d, v);
      if (h - water_level(d) > 5.0 || slope_at(d, v, h) > 0.44) continue;
      int id = k ? 8 : (r.next() < 0.13 ? 7 : 6);
      float sc = static_cast<float>(0.75 + r.next() * 0.55);
      place(id, d, v, h, 0.68 + r.next() * 0.91, {sc, sc, sc});
    }
  }

  for (double s = std::max(8.0, s_min); s < std::min(2580.0, s_max_band); s += (4.0 + r.next() * 5.0) / scale) {
    double side = r.next() < 0.5 ? -1.0 : 1.0;
    for (int j = 0; j < 8; ++j) {
      double d = s + r.next() * 5.0;
      double v = side * (half_width(d) + 0.72 + r.next() * 3.4);
      double h = height_at(d, v);
      if (in_zone(d, v, 0.5) || slope_at(d, v, h) > 0.73 || h < water_level(d)) continue;
      int id = j < 2 ? 5 : (j == 2 ? 6 : 8);
      float sc = static_cast<float>(0.72 + 0.35 * r.next());
      place(id, d, v, h, 0.36 + 0.76 * r.next(), {sc, sc, sc});
    }
  }

  g_scatter_descs.clear();
  for (uint32_t id = 0; id < 11; ++id) {
    const auto& st = g_scatter_stores[id];
    if (st.mats.empty()) continue;
    g_scatter_descs.push_back({
        id,
        static_cast<uint32_t>(st.mats.size() / 16),
        st.mats.data(),
        st.cols.data(),
    });
  }
  g_scatter_out.buckets = g_scatter_descs.empty() ? nullptr : g_scatter_descs.data();
  g_scatter_out.bucket_count = static_cast<uint32_t>(g_scatter_descs.size());
  return g_scatter_out;
}

}  // namespace river
