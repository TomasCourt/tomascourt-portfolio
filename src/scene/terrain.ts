// The ground: a mesh that follows the river, built in chunks so the GPU only draws what is near.

import {
  BufferGeometry,
  BufferAttribute,
  Color,
  Mesh,
  MeshStandardMaterial, TextureLoader, SRGBColorSpace,
} from "three";
import { fbm, lerp, smoothstep } from "./math";
import { frameAt, HALF_SPAN, heightAt, S_MIN, waterLevel } from "./river";

export const TERRAIN_END = 3010;

export type Quality = "high" | "low";

/**
 * Upstream of the first bend the river runs straight, so the mesh can spread much wider there
 * and frame the cordillera behind the spring. Columns past 60 m are pushed outwards.
 */
const WIDE_SPAN = 480;
function stretch(v: number, s: number): number {
  const k = 1 - smoothstep(-30, 135, s);
  const a = Math.abs(v);
  if (k <= 0 || a <= 60) return v;
  const f = 1 + k * ((WIDE_SPAN - 60) / (HALF_SPAN - 60) - 1);
  return Math.sign(v) * (60 + (a - 60) * f);
}

function lateralColumns(quality: Quality): number[] {
  const k = quality === "low" ? 1.6 : 1;
  const half: number[] = [];
  let v = 0;
  while (v < HALF_SPAN) {
    const step = (v < 12 ? 0.9 : v < 50 ? 1.7 : v < 105 ? 4.2 : 9) * k;
    v = Math.min(HALF_SPAN, v + step);
    half.push(v);
  }
  return [...half.slice().reverse().map((x) => -x), 0, ...half];
}

const C = {
  sand: new Color("#c8b48c"),
  mud: new Color("#6d5c48"),
  grass: new Color("#748750"),
  lush: new Color("#4d6e45"),
  dry: new Color("#9b9158"),
  forest: new Color("#344e27"),
  rock: new Color("#7c7068"),
  andes: new Color("#997766"),
  darkRock: new Color("#534d57"),
  snow: new Color("#eef2f7"),
};

const tmp = new Color();
const stone = new Color();
const tmp2 = new Color();

function groundColor(s: number, x: number, z: number, h: number, slope: number, out: Color) {
  const W = waterLevel(s);
  const above = h - W;
  const n = fbm(x * 0.02, z * 0.02, 3);
  const n2 = fbm(x * 0.004 + 9.1, z * 0.004 - 3.3, 3);
  const scrub = fbm(x * 0.011 - 4.3, z * 0.011 + 6.7, 3);

  // meadows, drier with height, darker sclerophyllous scrub patches on open slopes
  out.copy(C.grass).lerp(C.lush, smoothstep(-0.3, 0.5, n2));
  out.lerp(C.dry, smoothstep(25, 110, above + n * 30) * 0.8);
  out.lerp(C.forest, smoothstep(0.08, 0.52, n * 0.65 + scrub * 0.5) * 0.68);

  const coast = smoothstep(1870, 2590, s);
  out.lerp(C.dry, 0.32 * smoothstep(450, 930, s) * (1 - coast));
  out.lerp(C.lush, coast * (0.24 + 0.17 * n2));
  // the Andes upstream: reddish rock and scree
  const andes = 1 - smoothstep(380, 700, s);
  stone.copy(C.rock).lerp(C.andes, smoothstep(-0.2, 0.6, n2));
  const rockiness = Math.max(smoothstep(0.42, 0.68, slope), andes * smoothstep(20, 70, above) * 0.85);
  out.lerp(stone, rockiness);
  out.lerp(C.darkRock, smoothstep(0.75, 0.95, slope) * 0.6);

  // banks: wet mud near the water, sand on the floodplain edge downstream
  if (above < 2.2) {
    tmp2.copy(C.mud).lerp(C.sand, smoothstep(600, 1200, s) * 0.75);
    out.lerp(tmp2, 1 - smoothstep(0.4, 2.2, above));
  }
  // beaches at the mouth
  if (s > 2600 && h < 3.5 && h > -3) out.lerp(C.sand, smoothstep(2600, 2760, s) * (1 - smoothstep(1.5, 3.5, h)));

  // snow on the high peaks, not on cliffs
  const snowLine = 322 + n * 34 + n2 * 18;
  const snow = smoothstep(snowLine, snowLine + 31, h) * (1 - smoothstep(0.52, 0.86, slope));
  out.lerp(C.snow, snow);

  // subtle value noise so faces do not look flat-painted
  const v = 0.92 + 0.16 * (n * 0.5 + 0.5);
  const patch = fbm(x*.085,z*.085,2);
  out.multiplyScalar(v*(1+.24*patch)*(1-.4*(1-smoothstep(.02,.76,above))));
  return out;
}

export function terrainJobs(material: MeshStandardMaterial, quality: Quality) {
  const jobs: { s: number; build: () => Mesh }[] = [];
  const cols = lateralColumns(quality);
  const nc = cols.length;
  const stepS = quality === "low" ? 3.1 : 1.86;
  const rowsTotal = Math.ceil((TERRAIN_END - S_MIN) / stepS) + 1;
  const rowsPerChunk = Math.round(260 / stepS);

  // Heights for one extra row on each side of a chunk so slope works across seams.
  for (let r0 = 0; r0 < rowsTotal - 1; r0 += rowsPerChunk) {
    const r1 = Math.min(rowsTotal - 1, r0 + rowsPerChunk);
    const s = S_MIN + (r0 + r1) * stepS / 2;
    jobs.push({ s, build: () => chunk(r0, r1, s) });
  }
  return jobs;

  function chunk(r0: number, r1: number, center: number) {
    const nr = r1 - r0 + 1;
    const pos = new Float32Array(nr * nc * 3);
    const col = new Float32Array(nr * nc * 3);
    const normal = new Float32Array(nr*nc*3);
    const biome = new Float32Array(nr*nc*3);
    const hs = new Float32Array((nr + 2) * nc);
    const vs = new Float32Array((nr + 2) * nc);
    const ss = new Float32Array(nr + 2);
    for (let rr = -1; rr <= nr; rr++) {
      const s = S_MIN + (r0 + rr) * stepS;
      ss[rr + 1] = s;
      for (let c = 0; c < nc; c++) {
        const v = stretch(cols[c], s);
        vs[(rr + 1) * nc + c] = v;
        hs[(rr + 1) * nc + c] = heightAt(s, v);
      }
    }
    for (let rr = 0; rr < nr; rr++) {
      const s = ss[rr + 1];
      const f = frameAt(s);
      const fx = f.x, fz = f.z, rx = f.rx, rz = f.rz;
      for (let c = 0; c < nc; c++) {
        const v = vs[(rr + 1) * nc + c];
        const h = hs[(rr + 1) * nc + c];
        const x = fx + rx * v;
        const z = fz + rz * v;
        const idx = (rr * nc + c) * 3;
        pos[idx] = x;
        pos[idx + 1] = h;
        pos[idx + 2] = z;
        // slope from neighbours (rise over run, mapped to 0..1)
        const cl = Math.max(0, c - 1), cr = Math.min(nc - 1, c + 1);
        const dv = (hs[(rr + 1) * nc + cr] - hs[(rr + 1) * nc + cl]) / Math.max(0.001, vs[(rr + 1) * nc + cr] - vs[(rr + 1) * nc + cl]);
        const ds = (hs[(rr + 2) * nc + c] - hs[rr * nc + c]) / (2 * stepS);
        const grad = Math.sqrt(dv * dv + ds * ds);
        const inv = 1 / Math.sqrt(1 + grad * grad);
        normal[idx] = (-rx*dv-rz*ds)*inv;
        normal[idx+1] = inv;
        normal[idx+2] = (-rz*dv+rx*ds)*inv;
        const slope = 1 - inv;
        const above=h-waterLevel(s);
        const patch=fbm(x*.053,z*.053,2);
        biome[idx]=1-smoothstep(.6,3.3,above+patch*.85);
        biome[idx+1]=Math.max(smoothstep(.08,.56,slope+patch*.11),
          (1-smoothstep(400,790,s))*smoothstep(10,53,above));
        biome[idx+2]=smoothstep(-.17,.32,patch+.16*(1-smoothstep(350,750,s)));
        groundColor(s, x, z, h, lerp(slope, slope * 1.15, 0.5), tmp);
        // Bake soft occlusion into concave sections, including chunk borders.
        const basin = (hs[(rr + 2) * nc + c] + hs[rr * nc + c] - 2 * h) / stepS;
        tmp.multiplyScalar(1 - 0.19 * smoothstep(0, 0.75, basin));
        col[idx] = tmp.r;
        col[idx + 1] = tmp.g;
        col[idx + 2] = tmp.b;
      }
    }
    const index: number[] = [];
    for (let rr = 0; rr < nr - 1; rr++) {
      for (let c = 0; c < nc - 1; c++) {
        const a = rr * nc + c;
        const b = a + 1;
        const d = a + nc;
        const e = d + 1;
        // counter-clockwise seen from above; alternate the diagonal for a less regular facet pattern
        if ((rr + c) % 2 === 0) index.push(a, b, d, b, e, d);
        else index.push(a, e, d, a, b, e);
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(pos, 3));
    geo.setAttribute("color", new BufferAttribute(col, 3));
    geo.setIndex(index);
    geo.setAttribute("normal",new BufferAttribute(normal,3));
    geo.setAttribute("aBiome",new BufferAttribute(biome,3));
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
