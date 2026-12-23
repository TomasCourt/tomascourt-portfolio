#pragma once

#include <cmath>
#include <cstdint>

#ifdef __wasm__
#define RIVER_API(ret, name) extern "C" __attribute__((visibility("default"), export_name(#name))) ret name
#else
#define RIVER_API(ret, name) extern "C" ret name
#endif

namespace river {

constexpr float PI_F = 3.14159265358979323846f;
constexpr float TAU_F = 6.28318530717958647692f;
constexpr double PI_D = 3.14159265358979323846;

struct Vec2 {
  float x = 0.0f;
  float y = 0.0f;
};

struct Vec3 {
  float x = 0.0f;
  float y = 0.0f;
  float z = 0.0f;

  constexpr Vec3() = default;
  constexpr Vec3(float x_, float y_, float z_) : x(x_), y(y_), z(z_) {}

  constexpr Vec3 operator+(const Vec3& o) const { return {x + o.x, y + o.y, z + o.z}; }
  constexpr Vec3 operator-(const Vec3& o) const { return {x - o.x, y - o.y, z - o.z}; }
  constexpr Vec3 operator-() const { return {-x, -y, -z}; }
  constexpr Vec3 operator*(float s) const { return {x * s, y * s, z * s}; }
  constexpr Vec3 operator/(float s) const { return {x / s, y / s, z / s}; }
  Vec3& operator+=(const Vec3& o) {
    x += o.x;
    y += o.y;
    z += o.z;
    return *this;
  }

  constexpr float dot(const Vec3& o) const { return x * o.x + y * o.y + z * o.z; }
  constexpr Vec3 cross(const Vec3& o) const {
    return {y * o.z - z * o.y, z * o.x - x * o.z, x * o.y - y * o.x};
  }
  float len_sq() const { return x * x + y * y + z * z; }
  float len() const { return std::sqrt(len_sq()); }
  Vec3 normalized() const {
    float l = len();
    return l > 1e-8f ? Vec3{x / l, y / l, z / l} : Vec3{0.0f, 1.0f, 0.0f};
  }
  Vec3 orthogonal() const {
    Vec3 a = std::fabs(x) < 0.8f ? Vec3{1.0f, 0.0f, 0.0f} : Vec3{0.0f, 1.0f, 0.0f};
    return cross(a).normalized();
  }
};

inline constexpr Vec3 lerp3(const Vec3& a, const Vec3& b, float t) {
  return {a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t};
}

/// Convert Blender Z-up (bx, by, bz) to Three.js Y-up (bx, bz, -by) (det = +1).
inline constexpr Vec3 b2t(float bx, float by, float bz) {
  return {bx, bz, -by};
}

struct Mat4 {
  float m[16] = {
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
  };

  static Mat4 identity() { return Mat4{}; }

  static Mat4 translation(float tx, float ty, float tz) {
    Mat4 r;
    r.m[12] = tx;
    r.m[13] = ty;
    r.m[14] = tz;
    return r;
  }

  static Mat4 euler_xyz(float rx, float ry, float rz) {
    float cx = std::cos(rx), sx = std::sin(rx);
    float cy = std::cos(ry), sy = std::sin(ry);
    float cz = std::cos(rz), sz = std::sin(rz);
    // R = Rz * Ry * Rx (matches Blender Euler('XYZ') & Three.js Matrix4.makeRotationFromEuler XYZ)
    Mat4 r;
    r.m[0] = cy * cz;
    r.m[1] = cy * sz;
    r.m[2] = -sy;
    r.m[4] = cz * sx * sy - cx * sz;
    r.m[5] = cx * cz + sx * sy * sz;
    r.m[6] = cy * sx;
    r.m[8] = cx * cz * sy + sx * sz;
    r.m[9] = cx * sy * sz - cz * sx;
    r.m[10] = cx * cy;
    return r;
  }

  static Mat4 scale(float sx, float sy, float sz) {
    Mat4 r;
    r.m[0] = sx;
    r.m[5] = sy;
    r.m[10] = sz;
    return r;
  }

  /// Match Three.js Matrix4 compose: T * R(XYZ) * S (Euler Y-rot-only or X*Y*Z).
  static Mat4 trs_xyz(const Vec3& t, const Vec3& rot, const Vec3& sc) {
    Mat4 r = euler_xyz(rot.x, rot.y, rot.z);
    r.m[0] *= sc.x;
    r.m[1] *= sc.x;
    r.m[2] *= sc.x;
    r.m[4] *= sc.y;
    r.m[5] *= sc.y;
    r.m[6] *= sc.y;
    r.m[8] *= sc.z;
    r.m[9] *= sc.z;
    r.m[10] *= sc.z;
    r.m[12] = t.x;
    r.m[13] = t.y;
    r.m[14] = t.z;
    return r;
  }

  Vec3 transform_point(const Vec3& p) const {
    return {
        m[0] * p.x + m[4] * p.y + m[8] * p.z + m[12],
        m[1] * p.x + m[5] * p.y + m[9] * p.z + m[13],
        m[2] * p.x + m[6] * p.y + m[10] * p.z + m[14],
    };
  }
};

/// What a surface is made of. The shader picks its texture from it.
enum Craft : int { kTimber = 0, kPlaster = 1, kStone = 2, kRoof = 3, kBare = 4 };

struct ColorRGB {
  float r = 1.0f;
  float g = 1.0f;
  float b = 1.0f;
  float craft = kBare;
};

struct Zone {
  double s = 0.0;
  double v = 0.0;
  double r = 0.0;
  double lift = 0.0;
  double top = 0.55;
};

struct MeshDesc {
  const float* positions;
  const float* normals;
  const float* colors;
  const uint32_t* indices;
  uint32_t vert_count;
  uint32_t idx_count;
  const float* aux_floats;
  uint32_t aux_count;
  const float* crafts;  // one Craft per vertex, only for props
};

struct ScatterBucketDesc {
  uint32_t species_id;  // 0..9 specimens, 10 = shade disc
  uint32_t count;
  const float* matrices;  // 16 * count floats
  const float* colors;    // 3 * count floats
};

struct ScatterDesc {
  const ScatterBucketDesc* buckets;
  uint32_t bucket_count;
};

}  // namespace river
