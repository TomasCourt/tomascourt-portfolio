// The ground: a mesh that follows the river, built in chunks so the GPU only draws what is near.

import {
  BufferGeometry,
  BufferAttribute,
  Mesh,
  MeshStandardMaterial, TextureLoader, SRGBColorSpace,
} from "three";
import { S_MIN, terrainZones } from "./river";
import { syncZonesToWasm, wasmTerrainChunk } from "./wasmAssets";

export const TERRAIN_END = 3010;

export type Quality = "high" | "low";

export function terrainJobs(material: MeshStandardMaterial, quality: Quality) {
  syncZonesToWasm(terrainZones());
  const jobs: { s: number; build: () => Mesh }[] = [];
  const stepS = quality === "low" ? 3.1 : 1.86;
  const rowsTotal = Math.ceil((TERRAIN_END - S_MIN) / stepS) + 1;
  const rowsPerChunk = Math.round(260 / stepS);

  for (let r0 = 0; r0 < rowsTotal - 1; r0 += rowsPerChunk) {
    const r1 = Math.min(rowsTotal - 1, r0 + rowsPerChunk);
    const s = S_MIN + (r0 + r1) * stepS / 2;
    jobs.push({ s, build: () => chunk(r0, r1, s) });
  }
  return jobs;

  function chunk(r0: number, r1: number, center: number) {
    const { position, color, normal, index, biome } = wasmTerrainChunk(quality, r0, r1);
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(position, 3));
    geo.setAttribute("color", new BufferAttribute(color, 3));
    geo.setIndex(new BufferAttribute(index, 1));
    geo.setAttribute("normal", new BufferAttribute(normal, 3));
    geo.setAttribute("aBiome", new BufferAttribute(biome, 3));
    geo.computeBoundingSphere();
    const mesh = new Mesh(geo, material);
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    mesh.userData.s = center;
    return mesh;
  }
}

export function createTerrainMaterial() {
  return new MeshStandardMaterial({
    vertexColors: true,
    flatShading: false,
    roughness: 0.96,
    metalness: 0,
  });
}

// Mirrored coordinates avoid sampling across atlas boundaries. Explicit gradients
// preserve the mip level at each fold. The two oblique projections hide repeats.
export const groundGLSL = /* glsl */ `
  uniform sampler2D uGroundAtlas;
  varying vec3 vSoilPoint;
  varying vec3 vBiome;
  vec3 groundTile(vec2 uv, vec2 cell) {
    vec2 t = abs(fract(uv*.5)*2.-1.);
    vec2 st = cell*.5+.012+t*.476;
    return textureGrad(uGroundAtlas,st,dFdx(uv)*.476,dFdy(uv)*.476).rgb;
  }
  vec3 soilColor(vec3 base,vec3 p,vec3 biome) {
    vec2 drift = vec2(sin(p.z*.48+p.x*.16),sin(p.x*.31-p.y*.18))*.24;
    vec2 q = p.xz + drift;
    vec3 turf = groundTile(q*.22,vec2(0.,1.));
    vec3 loam = groundTile(mat2(.87,.5,-.5,.87)*q*.29,vec2(1.,0.));
    vec3 gravel = groundTile(q*.33,vec2(0.,0.));
    vec3 n=abs(cross(dFdx(p),dFdy(p)));
    vec3 weight=n*n;
    weight/=max(dot(weight,vec3(1.)),.00000000001);
    vec3 cliff = groundTile(p.zy*.118+drift*.12,vec2(1.,1.))*weight.x
               + groundTile(p.xz*.126+drift*.08,vec2(1.,1.))*weight.y
               + groundTile(p.xy*.111+drift*.16,vec2(1.,1.))*weight.z;
    vec3 floorCol = mix(turf*vec3(1.04,1.47,1.93),loam*vec3(1.32,1.62,1.64),biome.z);
    vec3 detail = mix(mix(floorCol,cliff,biome.y),gravel,biome.x);
    float fade = 1.-smoothstep(68.,310.,length(p-cameraPosition));
    float snow = smoothstep(.42,.78,base.b);
    return mix(base,base*.39+detail*.62,fade*(1.-snow));
  }
`;

export function textureTerrain(material: MeshStandardMaterial, invalidate: () => void) {
  const atlas = new TextureLoader().load("/media/river-ground.jpg", () => {
    material.onBeforeCompile = shader => {
      shader.uniforms.uGroundAtlas = {value:atlas};
      shader.vertexShader = "attribute vec3 aBiome; varying vec3 vSoilPoint; varying vec3 vBiome;\n" +
        shader.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
          vSoilPoint=position;
          vBiome=aBiome;`);
      shader.fragmentShader = groundGLSL + shader.fragmentShader
        .replace("#include <color_fragment>", `#include <color_fragment>
          diffuseColor.rgb=soilColor(diffuseColor.rgb,vSoilPoint,vBiome);`)
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
          float grain=dot(diffuseColor.rgb,vec3(.24,.61,.15));
          normal=normalize(normal+vec3(-dFdx(grain),-dFdy(grain),0.)*.76);`);
    };
    material.needsUpdate=true;
    invalidate();
  });
  if (atlas) {
    atlas.colorSpace=SRGBColorSpace;
    atlas.anisotropy=2;
  }
  return atlas;
}
