// Run with node scripts/river-check.mjs after npm ci. No browser or GPU required.
// Transpile in a private folder so Node can resolve the same Three installation as Astro.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { PerspectiveCamera, TextureLoader } from "three";

const tmp = mkdtempSync(resolve(".river-check-"));
try {
  for (const dir of ["src/scene", "src/content"]) {
    for (const name of readdirSync(dir).filter(n => n.endsWith(".ts"))) {
      const src = readFileSync(join(dir, name), "utf8");
      const code = ts.transpileModule(src, {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
      }).outputText;
      writeFileSync(join(tmp, name.replace(/\.ts$/, ".mjs")),
        code.replace(/from "(\.\/[\w.]+)"/g, 'from "$1.mjs"'));
    }
  }
  const get = name => import(pathToFileURL(join(tmp, name + ".mjs")).href);
  const { Landmarks, registerZones } = await get("landmarks");
  const { GlowField } = await get("glow");
  const { WaterLights, createWaterMaterial } = await get("water");
  const { createAtmosphere, sampleAtmosphere } = await get("atmosphere");
  const { CameraRig } = await get("camera");
  const { milestones, experience, visibleProjects, pitches } = await get("site");
  const { terrainJobs, createTerrainMaterial } = await get("terrain");
  const { buildVegetation } = await get("vegetation");
  const { S } = await get("layout");
  const { S_MIN } = await get("river");

  // Canvas labels are irrelevant to projection. Avoid any real network requests.
  const ctx = {
    createLinearGradient: () => ({ addColorStop() {} }),
    fillRect() {}, strokeRect() {}, fillText() {}, measureText: () => ({ width: 10 })
  };
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  TextureLoader.prototype.load = () => {};
  const t = x => x.es || x, nameOf = t;
  const data = {
    milestones: milestones.map((m) => ({ year: nameOf(m.year), title: t(m.title) })),
    companies: experience.map((e) => ({ id: e.id, name: nameOf(e.company), sign: t(e.sign), accent: e.accent, kind: e.kind ?? "village" })),
    projects: visibleProjects.map((p) => ({ id: p.id, name: p.name, year: p.year })),
    pitches: pitches.map((p) => ({
      id: p.id,
      title: p.title,
      year: p.year,
      poster: p.video.poster,
      loop: p.video.loop,
      aspect: p.video.aspect,
    })),
  };
  registerZones(data);
  for (const quality of ["low", "high"]) {
    const glow = new GlowField(1200), lights = new WaterLights();
    const landmarks = new Landmarks(data, glow, lights, quality);
    const water = createWaterMaterial(), atmosphere = createAtmosphere();
    const lamp = landmarks.pois.find(p => p.s === S.mouth).pos;
    for (const job of terrainJobs(createTerrainMaterial(), quality)) {
      const mesh = job.build();
      for (const attr of Object.values(mesh.geometry.attributes)) assert.ok(attr.array.every(Number.isFinite));
    }
    for (let s = S_MIN + 30; s < 2880; s += 420) {
      const group = buildVegetation(quality, s, Math.min(s + 420, 2880));
      for (const m of group.children) assert.ok(m.instanceMatrix.array.every(Number.isFinite));
    }
    for (const aspect of [390 / 844, 16 / 9, 2.3]) {
      const camera = new PerspectiveCamera(aspect < 0.8 ? 68 : 55, aspect, 0.5, 7000);
      const rig = new CameraRig(camera, landmarks.pois);
      let previous, maxTurn = 0;
      for (let s = 0; s <= S.end; s += 2) {
        rig.jump(s);
        rig.update(s, 1 / 60, 0, true);
        camera.updateMatrixWorld();
        sampleAtmosphere(s, atmosphere);
        landmarks.update(1, camera.position, atmosphere, s, false);
        lights.update(water, camera.position, atmosphere.lamps);
        const dir = camera.getWorldDirection(lamp.clone());
        if (previous) maxTurn = Math.max(maxTurn, dir.angleTo(previous));
        previous = dir;
        assert.ok(camera.position.toArray().every(Number.isFinite));
        if (s === S.mouth || s === S.end) {
          const p = lamp.clone().project(camera);
          assert.ok(Math.abs(p.x) < 0.9 && p.y > 0.35 && p.y < 0.9 && Math.abs(p.z) < 1);
        }
      }
      assert.ok(maxTurn < Math.PI / 18, "camera jump exceeds 10 degrees per 2 m");
      console.log(quality, aspect.toFixed(2), "max turn", (maxTurn * 180 / Math.PI).toFixed(2));
    }
    landmarks.dispose();
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
