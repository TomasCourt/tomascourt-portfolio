// Forests, orchards and boulders, scattered with a fixed seed and drawn as instanced meshes,
// grouped by stretch of river so stretches out of view are culled.

import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide, Vector3, type Texture,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  InstancedBufferAttribute,
  MeshStandardMaterial,
  Object3D, MeshBasicMaterial, CircleGeometry,
} from "three";
import { decodeSpecimen } from "./meshPack";
import { treePack, sprays } from "./treePack";
import { fbm, rng, smoothstep } from "./math";
import { halfWidth, HALF_SPAN, heightAt, inZone, S_MIN, toWorld, waterLevel } from "./river";
import type { Quality } from "./terrain";

const TREE_KEYS = new Set(["pines", "araucaria", "leafy", "poplar", "peumo"]);
const isTree = (key: string) => TREE_KEYS.has(key);

const SILHOUETTES: Record<string, { ortho: number; u0: number; v0: number; scale: number }> = {
  pines: { ortho: 11.13, u0: 0, v0: 0.5, scale: 1 },
  araucaria: { ortho: 11.76, u0: 0.5, v0: 0.5, scale: 1 },
  leafy: { ortho: 8.4, u0: 0, v0: 0, scale: 1 },
  peumo: { ortho: 8.4, u0: 0, v0: 0, scale: 0.88 },
  poplar: { ortho: 13.65, u0: 0.5, v0: 0, scale: 1 },
};

function crossedTreeGeometry(key: string): BufferGeometry {
  const spec = SILHOUETTES[key] ?? SILHOUETTES.leafy;
  const s = spec.ortho * spec.scale;
  const hw = s * 0.5;
  const y0 = -0.025 * s;
  const y1 = 0.975 * s;
  const pad = 0.002;
  const ua = spec.u0 + pad;
  const ub = spec.u0 + 0.5 - pad;
  const va = spec.v0 + pad;
  const vb = spec.v0 + 0.5 - pad;
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (let p = 0; p < 3; p++) {
    const a = (p * Math.PI) / 3;
    const cx = Math.cos(a);
    const cz = Math.sin(a);
    const nx = cx * 0.42;
    const nz = cz * 0.42;
    const base = pos.length / 3;
    for (const [sx, y, u, v] of [
      [-1, y0, ua, va],
      [1, y0, ub, va],
      [1, y1, ub, vb],
      [-1, y1, ua, vb],
    ]) {
      pos.push(cx * hw * sx, y, cz * hw * sx);
      const len = Math.hypot(nx * sx, 0.82, nz * sx);
      norm.push((nx * sx) / len, 0.82 / len, (nz * sx) / len);
      uv.push(u, v);
      col.push(1, 1, 1);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute("normal", new BufferAttribute(new Float32Array(norm), 3));
  geo.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  geo.setAttribute("color", new BufferAttribute(new Float32Array(col), 3));
  geo.setIndex(idx);
  return geo;
}

export function paint(geo: BufferGeometry, hex: string) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new Color(hex);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute("color", new BufferAttribute(arr, 3));
  if (g.attributes.uv) g.deleteAttribute("uv");
  return g;
}

type Key = keyof typeof treePack | "shade";

function specimen(key: keyof typeof treePack, detailed = false) {
  return decodeSpecimen(treePack[key][detailed ? 1 : 0]);
}

export function rockGeometry() {
  return specimen("rocks",true);
}
export type Grove = { key: Key; poses: Float32Array; colors: Float32Array }[];
export const breeze = { value: 0 };

function shape(key: Key, far = false): BufferGeometry {
  if (key === "shade") return new CircleGeometry(1,12).rotateX(-Math.PI/2);
  if (isTree(key)) return crossedTreeGeometry(key);
  if (!far) return specimen(key);
  if (key === "rocks") return specimen("rocks", false);
  return specimen(key, false);
}

export function scatter(quality: Quality, sMin: number, sMax: number): Grove {
  const scale = quality === "low" ? 0.4 : 1;
  const buckets = new Map<Key, { key: Key; mats: number[]; cols: number[] }>();
  const r = rng(4242 + Math.floor(sMin));
  const o = new Object3D();
  const c = new Color();

  const slopeAt = (s: number, v: number, h: number) => {
    const hx = heightAt(s, v + 1.5) - h;
    const hz = heightAt(s + 1.5, v) - h;
    return Math.sqrt(hx * hx + hz * hz) / 1.5;
  };

  const place = (key: Key, s: number, v: number, h: number, size: number, tint: Color, slope = 0) => {
    const { x, z } = toWorld(s, v);
    const sink = key === "rocks" ? 0.46 + slope * 0.36 : 0.65 + slope * 0.48;
    o.position.set(x, h - sink * size, z);
    if (key === "rocks") o.rotation.set(r() * 0.6, r() * Math.PI * 2, r() * 0.6);
    else o.rotation.set(0, r() * Math.PI * 2, 0);
    o.scale.set(size * (0.79 + 0.48 * r()), size * (0.8 + 0.54 * r()), size);
    o.updateMatrix();
    const id = key;
    let b = buckets.get(id);
    if (!b) buckets.set(id, (b = { key, mats: [], cols: [] }));
    for (let i = 0; i < 16; i++) b.mats.push(o.matrix.elements[i]);
    // Preserve bark and foliage palettes. Apply only a mild per-plant tint.
    if (key==="poplar") tint.multiplyScalar(.56);
    const weight = key === "rocks" ? .54 : key==="poplar" ? .52 : .27;
    b.cols.push(1+(tint.r-1)*weight, 1+(tint.g-1)*weight, 1+(tint.b-1)*weight);
    if (key !== "grass" && key !== "rush" && key !== "log" && slope < 0.16 && Math.abs(v) < 42 && h - waterLevel(s) < 3.2) {
      const k = key === "rocks" || key === "shrub" ? 1.05 : 2.35;
      let shade = buckets.get("shade");
      if (!shade) buckets.set("shade", shade = {key:"shade",mats:[],cols:[]});
      o.position.y = h + 0.08;
      o.rotation.set(0,0,0);
      o.scale.set(k*size,1,k*size*0.8);
      o.updateMatrix();
      shade.mats.push(...o.matrix.elements);
      shade.cols.push(1,1,1);
    }
  };

  const attempts = Math.round(9200 * scale * (sMax - sMin) / (2880 - S_MIN - 30));
  for (let k = 0; k < attempts; k++) {
    const s = sMin + r() * (sMax - sMin);
    const R = halfWidth(s);
    const side = r() < 0.5 ? -1 : 1;
    const maxReach = s > 560 ? Math.min(115, HALF_SPAN - R - 10) : HALF_SPAN - R - 8;
    const v = side * (R + 1.5 + Math.pow(r(), 2.25) * maxReach);
    const h = heightAt(s, v);
    const W = waterLevel(s);
    const above = h - W;
    if (above < 0.9 || h < 1.2) continue;
    if (inZone(s, v, 3)) continue;
    // keep the banks clear in the valley so trees frame rather than block the camera
    if (s > 560 && Math.abs(v) < R + 8 + (s > 1700 ? 6 : 0)) continue;
    // and keep the opening shot of the spring uncluttered
    if (s > -95 && s < 150 && Math.abs(v) < R + 15) continue;
    const slope = slopeAt(s, v, h);
    if (slope > 1.1) continue;
    const { x, z } = toWorld(s, v);
    const forest = fbm(x * 0.006 + 2.1, z * 0.006 - 7.7, 3);
    const snow = smoothstep(320, 360, h);
    const andes = 1 - smoothstep(420, 760, s);
    const roll = r();

    // boulders: canyon floors, river banks upstream, scree
    if (roll < 0.14 + andes * 0.25 + smoothstep(0.6, 1.0, slope) * 0.3) {
      const near = above < 6;
      const size = 0.5 + r() * (near ? 1.6 : 2.6) + andes * r() * 2;
      c.setHSL(0.07 + r() * 0.03, 0.08 + andes * 0.12, 0.42 + r() * 0.16);
      place("rocks", s, v, h, size, c, slope);
      continue;
    }
    if (snow > 0.5 || slope > 0.69) continue;
    // Gallery forests hug the lower river valley and canyon gullies; upper ridges stay grassy/rocky.
    const riparian = 0.28 * (1 - smoothstep(4, 34, above));
    const ridgeClear = 0.26 * smoothstep(26, 70, above);
    const keep = smoothstep(0.02, 0.35, forest + riparian - ridgeClear);
    if (r() > keep) continue;

    const usePine = andes > 0.58 ? r() < 0.96 : andes > 0.35 || above > 35 ? r() < 0.82 : r() < 0.35;
    if (usePine) {
      c.setHSL(0.3 + r() * 0.06, 0.35 + r() * 0.2, 0.45 + r() * 0.2).multiplyScalar(1.6);
      place(andes > 0.62 && r() < 0.28 ? "araucaria" : "pines", s, v, h, 0.75 + r() * 0.75, c, slope);
    } else {
      c.setHSL(0.18 + r() * 0.12, 0.45 + r() * 0.2, 0.42 + r() * 0.18).multiplyScalar(1.6);
      place(above < 4 && s < 1650 ? "poplar" : r() < 0.5 ? "peumo" : "leafy", s, v, h, 0.7 + r() * 0.7, c, slope);
    }
  }

  // Bank clusters break up the waterline. Avoid the plots, rapids and sea.
  for (let s = Math.max(0, sMin); s < Math.min(2640, sMax); s += 1.6 + r() * 6 / scale) {
    const side = r() < 0.5 ? 1 : -1;
    const n = 2 + Math.floor(4 * r());
    for (let k = 0; k < n; k++) {
      const t = s + 0.72 * k, v = side * (halfWidth(t) + r() * 2.4);
      if (inZone(t, v, 1) || Math.abs(waterLevel(t + 1) - waterLevel(t)) > 0.25) continue;
      const rock = k === 0 || t < 530;
      place(rock ? "rocks" : "rush", t, v, heightAt(t,v), 0.42 + r() * 0.93,
        c.setScalar(0.68 + 0.45 * r()));
    }
  }

  for (let s = Math.max(sMin, -90); s < Math.min(2670,sMax); s += (2 + 6*r()) / scale) {
    const side = r() < 0.5 ? -1 : 1;
    for (let k = 0; k < 5; k++) {
      const d = s + r()*4, v = side*(halfWidth(d) + 3 + 8*r());
      if (inZone(d,v,1)) continue;
      const h = heightAt(d,v);
      if (h - waterLevel(d) > 5 || slopeAt(d,v,h) > 0.44) continue;
      place(k ? "grass" : r() < 0.13 ? "log" : "shrub",d,v,h,0.68+r()*0.91,c.setScalar(0.75+r()*0.55));
    }
  }
  // Low groundcover grows in drifts, denser in pockets next to the water.
  for (let s=Math.max(8,sMin);s<Math.min(2580,sMax);s+=(4+r()*5)/scale) {
    const side=r()<.5?-1:1;
    for (let j=0;j<8;j++) {
      const d=s+r()*5, v=side*(halfWidth(d)+.72+r()*3.4);
      const h=heightAt(d,v);
      if (inZone(d,v,.5) || slopeAt(d,v,h)>.73 || h<waterLevel(d)) continue;
      place(j<2?"rocks":j===2?"shrub":"grass",d,v,h,.36+.76*r(),c.setScalar(.72+.35*r()));
    }
  }
  return [...buckets.values()].map(b => ({ key:b.key, poses:new Float32Array(b.mats), colors:new Float32Array(b.cols) }));
}

export function makeGrove(data: Grove, center: number) {
  const group = new Group();
  group.name = "vegetation";
  group.userData.s = center;
  group.userData.grove = data;
  const solid = new MeshStandardMaterial({vertexColors:true, flatShading:true, roughness:0.95});
  const moving = solid.clone();
  moving.flatShading = false;
  const blades = moving.clone();
  blades.side = DoubleSide;
  const card = moving.clone();
  card.side = DoubleSide;
  card.color.setRGB(0.84, 0.87, 0.84);
  card.roughness = 0.98;
  card.alphaTest = 0.38;
  card.alphaToCoverage = true;
  card.emissive.set(0x101a0d);
  card.emissiveIntensity = 0.16;
  group.userData.treeMat = moving;
  group.userData.cardMat = card;
  moving.onBeforeCompile = shader => {
    shader.uniforms.uWind = breeze;
    shader.vertexShader = "uniform float uWind;\n" + shader.vertexShader.replace("#include <begin_vertex>",
      `#include <begin_vertex>
       float phase = instanceMatrix[3].x * 0.14 + instanceMatrix[3].z * 0.06;
       float gust = sin(phase + uWind * 1.7) - sin(phase);
       transformed.x += gust * max(0.0,position.y - 0.7) * 0.017;
       transformed.z += gust * min(1.0, max(0.0,position.y - 0.66)) * 0.054;`);
  };
  blades.onBeforeCompile = moving.onBeforeCompile;
  card.onBeforeCompile = moving.onBeforeCompile;
  for (const {key,poses,colors} of data) {
    const small = ["shade","grass","rush","shrub","log"].includes(key);
    const mat = key === "shade" ? new MeshBasicMaterial({color:0x18211b, transparent:true, opacity:0.13,
      depthWrite:false, polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-1}) :
      key === "rocks" || key === "log" ? solid : key === "grass" || key === "rush" ? blades :
      isTree(key) ? card : moving;
    const mesh = new InstancedMesh(shape(key),mat,poses.length/16);
    mesh.instanceMatrix.array.set(poses);
    mesh.instanceColor = new InstancedBufferAttribute(colors,3);
    mesh.name = key;
    mesh.userData.small = small;
    mesh.userData.near = mesh.geometry;
    mesh.userData.s = center;
    mesh.computeBoundingSphere();
    group.add(mesh);
    if (key !== "shade") mesh.userData.source = {poses,colors};
  }
  return group;
}

// Each fan grows out of a Blender branch, in two angled planes on open crowns.
// Alpha testing writes depth and keeps overlapping leaves order independent.
function leafFans(key: string) {
  const geo = new BufferGeometry();
  const pine = key==="pines" || key==="araucaria";
  const u = pine || key==="poplar" ? 0 : .5;
  const v = pine || key==="leafy" ? .5 : 0;
  const positions:number[]=[], uv:number[]=[], index:number[]=[];
  const cluster = sprays[key];
  for (let i=0; i<cluster.length; i++) {
    const [x,y,z,angle,w,d,h] = cluster[i];
    if (!pine && w>.85) continue;
    const a=angle + Math.sin(i*17.27)*.75;
    const width=Math.max(w*.85,d*1.36);
    const height=Math.max(.43,h*1.78);
    const lean=key==="pines" ? w*1.42 : w*.82;
    const start = positions.length/3;
    for (const [side,t] of [[-1,0],[1,0],[1,1],[-1,1]]) {
      const radial=(t-.14)*lean;
      positions.push(x+radial*Math.cos(a)+side*width*Math.sin(a),
        y+(t-.38)*height+(key==="pines"?-.37:0)*radial,
        z-radial*Math.sin(a)+side*width*Math.cos(a));
      uv.push(u+.25+side*.244,v+.006+t*.488);
    }
    index.push(start,start+1,start+2,start,start+2,start+3);
  }
  geo.setAttribute("position",new BufferAttribute(new Float32Array(positions),3));
  geo.setAttribute("uv",new BufferAttribute(new Float32Array(uv),2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

export type ForestMaps = { leaves?: Texture; ground?: Texture; silhouettes?: Texture };

function detailSurface(m: InstancedMesh, near: InstancedMesh, maps: ForestMaps) {
  if (sprays[m.name] && maps.leaves && !near.children.length) {
    const mat = new MeshStandardMaterial({
      map:maps.leaves,side:DoubleSide,alphaTest:.43,roughness:.94,alphaToCoverage:true,
      emissive:0x172111,emissiveIntensity:.46
    });
    mat.onBeforeCompile=(m.material as MeshStandardMaterial).onBeforeCompile;
    const fans = new InstancedMesh(leafFans(m.name),mat,0);
    fans.name="leaves";
    fans.boundingSphere=near.boundingSphere;
    fans.instanceMatrix=near.instanceMatrix;
    fans.instanceColor=near.instanceColor;
    near.add(fans);
  }
  if (m.name==="rocks" && maps.ground && near.material===m.material) {
    const rock=(m.material as MeshStandardMaterial).clone();
    rock.flatShading=false;
    rock.onBeforeCompile = shader => {
      shader.uniforms.uStone={value:maps.ground};
      shader.vertexShader="varying vec3 vGranite;\n"+shader.vertexShader.replace("#include <begin_vertex>",
        `#include <begin_vertex>
         vGranite=(instanceMatrix*vec4(position,1.)).xyz;`);
      shader.fragmentShader="uniform sampler2D uStone; varying vec3 vGranite;\n"+shader.fragmentShader.replace("#include <color_fragment>",
        `#include <color_fragment>
         vec2 axis=vec2(vGranite.x+.5*vGranite.z,vGranite.z+1.33*vGranite.y)*.18;
         vec2 uvRock=.512+abs(fract(axis*.5)*2.-1.)*.476;
         vec3 mineral=textureGrad(uStone,uvRock,dFdx(axis)*.476,dFdy(axis)*.476).rgb;
         diffuseColor.rgb*=.42+mineral*2.28;`);
    };
    near.material=rock;
  }
}

// Only repartition when the camera has moved appreciably. The broad bounding
// sphere covers both levels, including reverse travel and direct chapter jumps.
function splitNear(g: Group, m: InstancedMesh, eye: Vector3, tier: number, maps: ForestMaps) {
  const meta = m.userData;
  const {poses,colors} = meta.source as Grove[number];
  const total = poses.length/16;
  const range = [46,62,82,100][tier] * (meta.small ? .62 : m.name==="rocks" ? .72 : 1);
  let near: InstancedMesh | undefined = meta.detail;
  let midCount=0, nearCount=0;
  for (let i=0;i<total;i++) {
    const j=i*16;
    const dist2=(poses[j+12]-eye.x)**2+(poses[j+13]-eye.y)**2+(poses[j+14]-eye.z)**2;
    const close = dist2 < range*range;
    if (close && !near) {
      const mat = isTree(m.name) ? (g.userData.treeMat as MeshStandardMaterial) : m.material;
      near = new InstancedMesh(specimen(m.name as keyof typeof treePack,true),mat,total);
      near.instanceColor = new InstancedBufferAttribute(new Float32Array(colors.length),3);
      near.userData.isDetail = true;
      near.userData.s = meta.s;
      near.name = m.name+"-close";
      near.boundingSphere = m.boundingSphere!.clone();
      near.boundingSphere.radius += 5;
      meta.detail = near;
      g.add(near);
    }
    const dest = close ? near! : m;
    const slot = close ? nearCount++ : midCount++;
    const matrices = dest.instanceMatrix.array;
    for (let k=0;k<16;k++) matrices[slot*16+k] = poses[j+k];
    const tints=dest.instanceColor!.array;
    for (let k=0;k<3;k++) tints[slot*3+k]=colors[i*3+k];
  }
  m.count=midCount;
  m.instanceMatrix.needsUpdate = m.instanceColor!.needsUpdate = true;
  if (near) {
    if (nearCount) detailSurface(m,near,maps);
    near.count=nearCount;
    if (near.children.length) (near.children[0] as InstancedMesh).count=nearCount;
    near.visible=nearCount>0;
    near.castShadow=tier>=2;
    near.instanceMatrix.needsUpdate = near.instanceColor!.needsUpdate = true;
  }
}

export function groveDetail(g: Group, s: number, tier: number, eye?: Vector3, maps: ForestMaps = {}) {
  if (maps.silhouettes && g.userData.cardMat && g.userData.cardMat.map !== maps.silhouettes) {
    g.userData.cardMat.map = maps.silhouettes;
    g.userData.cardMat.needsUpdate = true;
  }
  const distance = Math.abs(s - g.userData.s);
  const last: Vector3 | undefined = g.userData.eye;
  const refresh = eye && (distance < 540 || g.userData.wasNear) &&
    (g.userData.leaves!==maps.leaves || g.userData.ground!==maps.ground || g.userData.silhouettes!==maps.silhouettes || !last || last.distanceToSquared(eye)>36 || g.userData.tier!==tier);
  if (refresh) {
    (g.userData.eye ??= new Vector3()).copy(eye);
    g.userData.leaves=maps.leaves;
    g.userData.ground=maps.ground;
    g.userData.silhouettes=maps.silhouettes;
    g.userData.tier=tier;
    g.userData.wasNear=distance < 540;
  }
  for (const child of g.children) {
    const m = child as InstancedMesh;
    if (m.userData.isDetail) continue;
    if (refresh && m.userData.source) splitNear(g,m,eye,tier,maps);
    m.visible = m.count>0 && (!m.userData.small || distance < 300 + tier*50);
    m.castShadow = tier >= 2 && !m.userData.small && !isTree(m.name) && distance < 320;
    if (m.userData.small) continue;
    if (distance > 350 + tier * 85) {
      m.geometry = m.userData.far ??= shape(m.name as Key,true);
    } else m.geometry = m.userData.near;
  }
}

export function buildVegetation(quality: Quality, start: number, end: number) {
  return makeGrove(scatter(quality,start,end),(start+end)/2);
}
