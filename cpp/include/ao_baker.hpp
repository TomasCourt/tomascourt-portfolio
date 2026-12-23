#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <vector>
#include "river_types.hpp"

namespace river {

/// Fast local uniform-grid CPU Ambient Occlusion baker.
/// Computes short-range hemisphere self-occlusion + analytical ground contact occlusion
/// without any external raytracing library.
class AOBaker {
 public:
  void bake(
      const std::vector<float>& positions,
      const std::vector<float>& normals,
      std::vector<float>& colors,
      float max_dist,
      float min_ao,
      float max_ao,
      float ground_y = 0.0f) {
    const uint32_t vert_count = static_cast<uint32_t>(positions.size() / 3);
    const uint32_t tri_count = vert_count / 3;  // called on non-indexed triangle soup before indexing
    if (tri_count == 0) return;

    Vec3 bmin{1e9f, 1e9f, 1e9f};
    Vec3 bmax{-1e9f, -1e9f, -1e9f};
    for (uint32_t i = 0; i < vert_count; ++i) {
      float x = positions[i * 3 + 0];
      float y = positions[i * 3 + 1];
      float z = positions[i * 3 + 2];
      bmin.x = std::min(bmin.x, x);
      bmin.y = std::min(bmin.y, y);
      bmin.z = std::min(bmin.z, z);
      bmax.x = std::max(bmax.x, x);
      bmax.y = std::max(bmax.y, y);
      bmax.z = std::max(bmax.z, z);
    }

    constexpr int G = 10;
    Vec3 extent = bmax - bmin;
    extent.x = std::max(extent.x, 0.1f);
    extent.y = std::max(extent.y, 0.1f);
    extent.z = std::max(extent.z, 0.1f);
    Vec3 inv_cell{G / extent.x, G / extent.y, G / extent.z};

    cell_counts_.assign(G * G * G, 0);
    tri_aabbs_.resize(tri_count * 6);

    for (uint32_t t = 0; t < tri_count; ++t) {
      uint32_t i0 = t * 9;
      float x0 = positions[i0 + 0], y0 = positions[i0 + 1], z0 = positions[i0 + 2];
      float x1 = positions[i0 + 3], y1 = positions[i0 + 4], z1 = positions[i0 + 5];
      float x2 = positions[i0 + 6], y2 = positions[i0 + 7], z2 = positions[i0 + 8];
      float tx0 = std::min({x0, x1, x2}), ty0 = std::min({y0, y1, y2}), tz0 = std::min({z0, z1, z2});
      float tx1 = std::max({x0, x1, x2}), ty1 = std::max({y0, y1, y2}), tz1 = std::max({z0, z1, z2});
      tri_aabbs_[t * 6 + 0] = tx0;
      tri_aabbs_[t * 6 + 1] = ty0;
      tri_aabbs_[t * 6 + 2] = tz0;
      tri_aabbs_[t * 6 + 3] = tx1;
      tri_aabbs_[t * 6 + 4] = ty1;
      tri_aabbs_[t * 6 + 5] = tz1;

      int cx0 = std::clamp(static_cast<int>((tx0 - bmin.x) * inv_cell.x), 0, G - 1);
      int cy0 = std::clamp(static_cast<int>((ty0 - bmin.y) * inv_cell.y), 0, G - 1);
      int cz0 = std::clamp(static_cast<int>((tz0 - bmin.z) * inv_cell.z), 0, G - 1);
      int cx1 = std::clamp(static_cast<int>((tx1 - bmin.x) * inv_cell.x), 0, G - 1);
      int cy1 = std::clamp(static_cast<int>((ty1 - bmin.y) * inv_cell.y), 0, G - 1);
      int cz1 = std::clamp(static_cast<int>((tz1 - bmin.z) * inv_cell.z), 0, G - 1);
      for (int z = cz0; z <= cz1; ++z)
        for (int y = cy0; y <= cy1; ++y)
          for (int x = cx0; x <= cx1; ++x) cell_counts_[(z * G + y) * G + x]++;
    }

    cell_offsets_.resize(G * G * G + 1);
    uint32_t total_refs = 0;
    for (int i = 0; i < G * G * G; ++i) {
      cell_offsets_[i] = total_refs;
      total_refs += cell_counts_[i];
    }
    cell_offsets_[G * G * G] = total_refs;
    cell_tris_.resize(total_refs);
    cell_cursor_ = cell_offsets_;

    for (uint32_t t = 0; t < tri_count; ++t) {
      int cx0 = std::clamp(static_cast<int>((tri_aabbs_[t * 6 + 0] - bmin.x) * inv_cell.x), 0, G - 1);
      int cy0 = std::clamp(static_cast<int>((tri_aabbs_[t * 6 + 1] - bmin.y) * inv_cell.y), 0, G - 1);
      int cz0 = std::clamp(static_cast<int>((tri_aabbs_[t * 6 + 2] - bmin.z) * inv_cell.z), 0, G - 1);
      int cx1 = std::clamp(static_cast<int>((tri_aabbs_[t * 6 + 3] - bmin.x) * inv_cell.x), 0, G - 1);
      int cy1 = std::clamp(static_cast<int>((tri_aabbs_[t * 6 + 4] - bmin.y) * inv_cell.y), 0, G - 1);
      int cz1 = std::clamp(static_cast<int>((tri_aabbs_[t * 6 + 5] - bmin.z) * inv_cell.z), 0, G - 1);
      for (int z = cz0; z <= cz1; ++z)
        for (int y = cy0; y <= cy1; ++y)
          for (int x = cx0; x <= cx1; ++x) cell_tris_[cell_cursor_[(z * G + y) * G + x]++] = t;
    }

    // 4 stratified hemisphere sample directions (local Z = normal) for fast architectural contact AO
    static constexpr float kDirs[4][3] = {
        {0.000f, 0.000f, 1.000f},
        {0.680f, 0.000f, 0.733f},
        {-0.340f, 0.589f, 0.733f},
        {-0.340f, -0.589f, 0.733f},
    };
    const float r_dist = std::min(max_dist, 0.95f);
    tri_stamp_.assign(tri_count, 0);
    uint32_t stamp = 1;

    scales_.resize(vert_count);
    for (uint32_t v = 0; v < vert_count; ++v) {
      Vec3 p{positions[v * 3 + 0], positions[v * 3 + 1], positions[v * 3 + 2]};
      Vec3 n{normals[v * 3 + 0], normals[v * 3 + 1], normals[v * 3 + 2]};
      // The two triangles of a face share corners, one right after the other
      const uint32_t face = v - v % 3;
      if (face >= 3) {
        uint32_t twin = UINT32_MAX;
        for (uint32_t k = face - 3; k < face && twin == UINT32_MAX; ++k) {
          bool same = true;
          for (uint32_t c = 0; c < 3 && same; ++c) {
            same = positions[k * 3 + c] == positions[v * 3 + c] && std::fabs(normals[k * 3 + c] - normals[v * 3 + c]) < 1e-4f;
          }
          if (same) twin = k;
        }
        if (twin != UINT32_MAX) {
          scales_[v] = scales_[twin];
          for (uint32_t c = 0; c < 3; ++c) colors[v * 3 + c] = std::min(1.8f, colors[v * 3 + c] * scales_[v]);
          continue;
        }
      }
      Vec3 t = n.orthogonal();
      Vec3 b = n.cross(t);
      Vec3 orig = p + n * 0.03f;

      int cx0 = std::clamp(static_cast<int>((p.x - r_dist - bmin.x) * inv_cell.x), 0, G - 1);
      int cy0 = std::clamp(static_cast<int>((p.y - r_dist - bmin.y) * inv_cell.y), 0, G - 1);
      int cz0 = std::clamp(static_cast<int>((p.z - r_dist - bmin.z) * inv_cell.z), 0, G - 1);
      int cx1 = std::clamp(static_cast<int>((p.x + r_dist - bmin.x) * inv_cell.x), 0, G - 1);
      int cy1 = std::clamp(static_cast<int>((p.y + r_dist - bmin.y) * inv_cell.y), 0, G - 1);
      int cz1 = std::clamp(static_cast<int>((p.z + r_dist - bmin.z) * inv_cell.z), 0, G - 1);

      // Gather nearby candidate triangles once per vertex
      cand_tris_.clear();
      ++stamp;
      for (int z = cz0; z <= cz1; ++z) {
        for (int y = cy0; y <= cy1; ++y) {
          for (int x = cx0; x <= cx1; ++x) {
            int cell = (z * G + y) * G + x;
            uint32_t a = cell_offsets_[cell], end = cell_offsets_[cell + 1];
            for (uint32_t k = a; k < end; ++k) {
              uint32_t tri = cell_tris_[k];
              if (tri_stamp_[tri] == stamp) continue;
              tri_stamp_[tri] = stamp;
              // Out of reach, or behind the surface
              const float* box = &tri_aabbs_[tri * 6];
              if (box[0] > orig.x + r_dist || box[3] < orig.x - r_dist || box[1] > orig.y + r_dist ||
                  box[4] < orig.y - r_dist || box[2] > orig.z + r_dist || box[5] < orig.z - r_dist) continue;
              const float front = n.x * ((n.x > 0.0f ? box[3] : box[0]) - orig.x) +
                                  n.y * ((n.y > 0.0f ? box[4] : box[1]) - orig.y) +
                                  n.z * ((n.z > 0.0f ? box[5] : box[2]) - orig.z);
              if (front > 0.0f) cand_tris_.push_back(tri);
            }
          }
        }
      }

      float occ = 0.0f;
      const uint32_t self_tri = v / 3;
      for (int r = 0; r < 4; ++r) {
        Vec3 dir = (t * kDirs[r][0] + b * kDirs[r][1] + n * kDirs[r][2]).normalized();
        float closest = r_dist;
        for (uint32_t tri : cand_tris_) {
          if (tri == self_tri) continue;
          float hit = ray_tri(orig, dir, closest, positions, tri);
          if (hit > 0.0f && hit < closest) closest = hit;
        }
        if (closest < r_dist) {
          occ += (1.0f - closest / r_dist);
        }
      }
      // Subtle analytical ground bounce occlusion near base
      float dy = p.y - ground_y;
      if (dy > -0.15f && dy < 0.85f && n.y < 0.35f) {
        occ += 0.20f * (1.0f - std::clamp((dy + 0.15f) / 1.0f, 0.0f, 1.0f));
      }

      float ao = std::clamp(1.0f - occ * 0.36f, 0.0f, 1.0f);
      float scale = min_ao + (max_ao - min_ao) * ao;
      scales_[v] = scale;
      colors[v * 3 + 0] = std::min(1.8f, colors[v * 3 + 0] * scale);
      colors[v * 3 + 1] = std::min(1.8f, colors[v * 3 + 1] * scale);
      colors[v * 3 + 2] = std::min(1.8f, colors[v * 3 + 2] * scale);
    }
  }

 private:
  static float ray_tri(
      const Vec3& orig,
      const Vec3& dir,
      float max_t,
      const std::vector<float>& pos,
      uint32_t tri) {
    const uint32_t b = tri * 9;
    const Vec3 v0{pos[b + 0], pos[b + 1], pos[b + 2]};
    const Vec3 v1{pos[b + 3], pos[b + 4], pos[b + 5]};
    const Vec3 v2{pos[b + 6], pos[b + 7], pos[b + 8]};
    const Vec3 e1 = v1 - v0;
    const Vec3 e2 = v2 - v0;
    const Vec3 pvec = dir.cross(e2);
    const float det = e1.dot(pvec);
    if (std::fabs(det) < 1e-6f) return -1.0f;
    const float inv_det = 1.0f / det;
    const Vec3 tvec = orig - v0;
    const float u = tvec.dot(pvec) * inv_det;
    if (u < 0.0f || u > 1.0f) return -1.0f;
    const Vec3 qvec = tvec.cross(e1);
    const float v = dir.dot(qvec) * inv_det;
    if (v < 0.0f || u + v > 1.0f) return -1.0f;
    const float t = e2.dot(qvec) * inv_det;
    return (t > 0.015f && t < max_t) ? t : -1.0f;
  }

  std::vector<uint32_t> cell_counts_;
  std::vector<uint32_t> cell_offsets_;
  std::vector<uint32_t> cell_cursor_;
  std::vector<uint32_t> cell_tris_;
  std::vector<float> tri_aabbs_;
  std::vector<uint32_t> tri_stamp_;
  std::vector<uint32_t> cand_tris_;
  std::vector<float> scales_;
};

}  // namespace river
