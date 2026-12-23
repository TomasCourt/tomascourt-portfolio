// Run with node scripts/river-check.mjs after npm ci. No browser or GPU required.
// Transpile in a private folder so Node can resolve the same Three installation as Astro.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { PerspectiveCamera, TextureLoader, Texture, Vector3 } from "three";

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
  const { WaterLights, createWaterMaterial, waterRange, buildRiver, buildSea } = await get("water");
  const { createAtmosphere, sampleAtmosphere } = await get("atmosphere");
  const { CameraRig } = await get("camera");
  const { FrameClock } = await get("frameClock");
  const { Governor } = await get("quality");
  for (const hz of [30, 50, 60, 75, 90, 120, 144, 165]) {
    const clock = new FrameClock();
    const drawn = [];
    for (let tick = 0; tick < hz * 10; tick++) {
      const now = tick * 1000 / hz;
      if (clock.due(now, false, false) && now > 3000) drawn.push(now);
    }
    const gaps = drawn.slice(1).map((t, i) => t - drawn[i]);
    assert.ok(Math.max(...gaps) - Math.min(...gaps) < 0.01, "idle frames are uneven at " + hz + " Hz");
    const fps = 1000 / gaps[0];
    assert.ok(fps >= 25 && fps <= 37.6, `idle runs at ${fps.toFixed(1)} fps at ${hz} Hz`);
    assert.ok(clock.due(10001, true, false));
    assert.ok(clock.due(10002, false, true));
    console.log(hz, "Hz idle", fps.toFixed(1), "fps, even");
  }
  // A display that shows each frame on the first refresh after it is done. `cost` is the time a
  // frame takes at each level. Scrolls for 0.85 s out of every 1.5 s, for three minutes.
  const ride = ({ cost, start, ceiling = 3, floor = 0, gpuTimes = true, hz = 60 }) => {
    const clock = new FrameClock(), governor = new Governor(start, floor, ceiling);
    const period = 1000 / hz, gpu = [];
    let changes = 0, now = 0, lastChange = 0;
    while (now < 180000) {
      const active = now % 1500 < 850;
      let step = period;
      if (!active && governor.rise(now)) { changes++; lastChange = now; clock.skip(); }
      if (clock.due(now, active, false)) {
        const ms = cost[governor.tier];
        step = Math.max(1, Math.ceil(ms / period - 0.02)) * period;
        gpu.push(ms);
        const measured = clock.sample(now, active);
        if (measured && governor.read(measured, clock.period, now, gpuTimes ? gpu.at(-1) : undefined)) {
          changes++; lastChange = now; clock.skip();
        }
      }
      now += step;
    }
    return { tier: governor.tier, changes, lastChange };
  };
  for (const [label, options, tier, most] of [
    ["comfortable GPU rises to the top and stays", { cost: [2, 4, 6, 8], start: 2 }, 3, 1],
    ["42 fps at the top is not accepted", { cost: [5, 8, 15, 24], start: 3 }, 2, 1],
    ["38 fps is not accepted either: one retry, then never", { cost: [5, 9, 26, 32], start: 2, floor: 1 }, 1, 3],
    ["no GPU times: tries the top twice, then stops", { cost: [5, 8, 13, 24], start: 2, gpuTimes: false }, 2, 4],
    ["mobile at 26 fps steps down", { cost: [14, 38, 0, 0], start: 1, ceiling: 1 }, 0, 1],
    ["nothing left to drop", { cost: [40, 0, 0, 0], start: 0, ceiling: 1 }, 0, 0],
    ["a 30 Hz screen is not a slow machine", { cost: [4, 20, 0, 0], start: 1, ceiling: 1, hz: 30 }, 1, 0],
    ["144 Hz is not chased", { cost: [3, 5, 11, 15], start: 2, hz: 144 }, 2, 0],
  ]) {
    const result = ride(options);
    assert.equal(result.tier, tier, label);
    assert.ok(result.changes <= most, `${label}: ${result.changes} changes`);
    assert.ok(result.lastChange < 150000, `${label}: still changing after ${result.lastChange / 1000} s`);
    console.log("quality:", label, `(${result.changes} changes)`);
  }
  const paused = new FrameClock();
  for (let t = 0; t <= 800; t += 50) assert.equal(paused.sample(t, true), undefined);
  paused.sample(850, false);
  assert.equal(paused.sample(5000, true), undefined, "time away counted as a frame");
  for (let t = 5050; t < 5100; t += 50) paused.sample(t, true);
  assert.equal(paused.sample(9000, true), undefined, "a pause must not end a window");
  const frozen = new FrameClock();
  let seen;
  for (let t = 0; t <= 2000; t += 400) seen ??= frozen.sample(t, true);
  assert.equal(seen.p90, 400, "long freezes must be measured");
  const { milestones, experience, visibleProjects, pitches } = await get("site");
  const { terrainJobs, createTerrainMaterial } = await get("terrain");
  const { buildVegetation, scatter, groveDetail } = await get("vegetation");
  const { S } = await get("layout");
  const { S_MIN, heightAt, terrainZones } = await get("river");
  const { initWasmAssets, SPECIMEN_KEYS, PROP_KEYS, wasmHeightAt, syncZonesToWasm, wasmProp } = await get("wasmAssets");
  await initWasmAssets();

  // Canvas labels are irrelevant to projection. Avoid any real network requests.
  const ctx = {
    createLinearGradient: () => ({ addColorStop() {} }),
    fillRect() {}, strokeRect() {}, fillText() {}, measureText: () => ({ width: 10 }),
    beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {}, closePath() {}, fill() {}, stroke() {},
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
  syncZonesToWasm(terrainZones());
  for (let i = 0; i < 200; i++) {
    const s = S_MIN + (i / 199) * (S.end - S_MIN + 200);
    const v = ((i % 9) - 4) * 28;
    const diff = Math.abs(wasmHeightAt(s, v) - heightAt(s, v));
    assert.ok(diff < 1e-4, `C++ vs TS height parity mismatch at s=${s}, v=${v}: diff=${diff}`);
  }
  console.log("C++ vs TS height parity verified across 200 samples (< 1e-4 m)");
  globalThis.self = {};
  await get("terrain.worker");
  for (const quality of ["low", "high"]) {
    const glow = new GlowField(1200), lights = new WaterLights();
    const landmarks = new Landmarks(data, glow, lights, quality);
    const water = createWaterMaterial(), atmosphere = createAtmosphere();
    const river = buildRiver(water,quality);
    const sea = buildSea(water,quality);
    assert.ok(sea.geometry.attributes.position.array.every(Number.isFinite));
    let maxRatio = 0;
    for (let s=0; s<=S.end; s+=4) {
      sampleAtmosphere(s,atmosphere);
      waterRange(river,s,atmosphere.fogFar);
      const {start,count} = river.geometry.drawRange;
      assert.ok(start>=0 && count>0 && start+count<=river.geometry.index.count && count%3===0);
      maxRatio = Math.max(maxRatio,count/river.geometry.index.count);
    }
    assert.ok(maxRatio<0.7);
    console.log(quality,"max river index use", (100*maxRatio).toFixed(1)+"%");
    const lamp = landmarks.pois.find(p => p.s === S.mouth).pos;
    const jobs = terrainJobs(createTerrainMaterial(),quality);
    const groves = [];
    for (let a=S_MIN+30; a<2880; a+=420) groves.push([a,Math.min(2880,a+420)]);
    const centers = [...jobs.map(j=>j.s), ...groves.map(([a,b])=>(a+b)/2)];
    const waiting = new Set(centers);
    assert.equal(waiting.size,centers.length,"duplicate job center");
    let ended = false;
    self.postMessage = (message, transfer) => {
      if (!message) { ended=true; return; }
      const result = structuredClone(message,{transfer});
      assert.ok(waiting.delete(result.s));
      if (result.grove) {
        const band = groves.find(([a,b]) => (a+b)/2===result.s);
        assert.deepEqual(result.grove,scatter(quality,...band));
      } else {
        const g = jobs.find(j=>j.s===result.s).build().geometry;
        assert.deepEqual(result.arrays,[g.attributes.position.array,g.attributes.color.array,g.attributes.normal.array,g.index.array,g.attributes.aBiome.array]);
      }
    };
    // The test shares the river module, so registerZones has already populated it.
    self.onmessage({data:{quality,groves,centers,zones:[]}});
    assert.ok(ended && !waiting.size);
    console.log(quality, centers.length, "transferred terrain and vegetation batches match");
    for (const job of jobs) {
      const mesh = job.build();
      for (const attr of Object.values(mesh.geometry.attributes)) assert.ok(attr.array.every(Number.isFinite));
    }
    for (let s = S_MIN + 30; s < 2880; s += 420) {
      const group = buildVegetation(quality, s, Math.min(s + 420, 2880));
      for (const pos of [group.userData.s, group.userData.s+1300, group.userData.s]) {
        groveDetail(group,pos,2);
        for (const m of group.children) {
          assert.ok(m.instanceMatrix.array.every(Number.isFinite));
          if (pos === group.userData.s) assert.equal(m.geometry,m.userData.near);
          else if (m.userData.small) assert.equal(m.visible,false);
          else assert.equal(m.geometry,m.userData.far);
        }
      }
    }
    const { makeGrove } = await get("vegetation");
    const maps = {ground:new Texture(),leaves:new Texture(),silhouettes:new Texture()};
    for (const key of SPECIMEN_KEYS) {
      const poses = new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
      const g = makeGrove([{key,poses,colors:new Float32Array([1,1,1])}],0);
      for (const x of [0,600,0]) {
        groveDetail(g,x,2,new Vector3(x,0,0),maps);
        assert.equal(g.children.reduce((sum,m)=>sum+m.count,0),1,"duplicate instance "+key);
        assert.equal(g.children[1].count,x?0:1);
        g.traverse(m=>{
          if (!m.geometry) return;
          const geom=m.geometry;
          for (const a of Object.values(geom.attributes)) assert.ok(a.array.every(Number.isFinite));
          if (geom.index) assert.ok(geom.index.array.every(i=>i<geom.attributes.position.count));
          else assert.equal(geom.attributes.position.count%3,0);
          if (m.name==="leaves") assert.equal(m.count,g.children[1].count);
        });
      }
    }
    console.log(quality, SPECIMEN_KEYS.length, "C++/Wasm specimens passed near/far/near");
    for (const key of PROP_KEYS) {
      const { geometry: geom, windows } = wasmProp(key, 0, 0, false);
      for (const a of Object.values(geom.attributes)) assert.ok(a.array.every(Number.isFinite), "non-finite prop " + key);
      assert.ok(geom.attributes.normal && geom.attributes.position.count % 3 === 0, "bad non-indexed prop " + key);
      if (key.startsWith("house_") || key.startsWith("station_") || key === "lighthouse_keeper") {
        assert.ok(windows.length > 0, "missing windows on " + key);
      }
      geom.dispose();
    }
    for (const seed of [1, 2, 3]) {
      const { geometry: hg } = wasmProp("house_valley", seed, 0.3, false);
      assert.ok(hg.attributes.position.count > 0);
      hg.dispose();
    }
    console.log(quality, PROP_KEYS.length, "C++/Wasm props verified");
    const { milestoneS, dockS, lanternS, screenS } = await get("layout");
    const stops = [
      ...milestones.map((m, i) => ({ label: `milestone:${m.title.es}`, s: milestoneS(i, milestones.length) })),
      ...experience.map((e, i) => ({ label: `job:${e.id}`, s: dockS(i) })),
      ...visibleProjects.map((p, i) => ({ label: `project:${p.id}`, s: lanternS(i, visibleProjects.length) })),
      ...pitches.map((p, i) => ({ label: `pitch:${p.id}`, s: screenS(i) })),
    ];
    for (const aspect of [360 / 800, 390 / 844, 430 / 932, 16 / 9, 2.3]) {
      const camera = new PerspectiveCamera(aspect < 0.8 ? 68 : aspect < 1.2 ? 62 : 55, aspect, 0.5, 7000);
      const rig = new CameraRig(camera, landmarks.pois);
      let previous, maxTurn = 0, maxTurnS = 0;
      for (let s = 0; s <= S.end; s += 2) {
        rig.jump(s);
        rig.update(s, 1 / 60, 0, true);
        camera.updateMatrixWorld();
        sampleAtmosphere(s, atmosphere);
        landmarks.update(1, camera.position, atmosphere, s, false);
        lights.update(water, camera.position, atmosphere.lamps);
        const dir = camera.getWorldDirection(lamp.clone());
        if (previous) {
          const turn = dir.angleTo(previous);
          if (turn > maxTurn) { maxTurn = turn; maxTurnS = s; }
        }
        previous = dir;
        assert.ok(camera.position.toArray().every(Number.isFinite));
        if (s === S.mouth || s === S.end) {
          const p = lamp.clone().project(camera);
          assert.ok(Math.abs(p.x) < 0.9 && p.y > 0.35 && p.y < 0.9 && Math.abs(p.z) < 1);
        }
      }
      for (const stop of stops) {
        const poi = landmarks.pois.find((item) => Math.abs(item.s - stop.s) < 0.5);
        assert.ok(poi, "missing POI for " + stop.label);
        rig.jump(stop.s);
        rig.update(stop.s, 1 / 60, 0, true);
        camera.updateMatrixWorld();
        const p = poi.pos.clone().project(camera);
        const xPct = 50 * (1 + p.x);
        const yPct = 50 * (1 - p.y);
        assert.ok(Math.abs(p.z) < 1, `${stop.label} behind camera at aspect ${aspect.toFixed(2)}`);
        if (aspect < 0.6) {
          assert.ok(xPct >= 15 && xPct <= 85 && yPct >= 10 && yPct <= 60,
            `${stop.label} portrait out of frame (${xPct.toFixed(1)}%, ${yPct.toFixed(1)}%) at aspect ${aspect.toFixed(2)}`);
        } else if (Math.abs(aspect - 16 / 9) < 0.05) {
          assert.ok(xPct >= 15 && xPct <= 88,
            `${stop.label} desktop out of frame (${xPct.toFixed(1)}%, ${yPct.toFixed(1)}%)`);
        }
      }
      assert.ok(maxTurn < Math.PI / 18, `camera jump exceeds 10 degrees per 2 m (${(maxTurn * 180 / Math.PI).toFixed(2)}° at s=${maxTurnS}, aspect=${aspect.toFixed(2)})`);
      console.log(quality, aspect.toFixed(2), "max turn", (maxTurn * 180 / Math.PI).toFixed(2));
    }
    // Scrolling fast must never swing the view. Targets move at 60 to 300 m/s, which is what
    // 300 to 1500 px/s of scroll asks for; the older settled-pose check above cannot see this.
    for (const aspect of [390 / 844, 16 / 9]) for (const dir of [1, -1]) for (const speed of [60, 120, 200, 300]) {
      const camera = new PerspectiveCamera(aspect < 0.8 ? 68 : 55, aspect, 0.5, 7000);
      const rig = new CameraRig(camera, landmarks.pois);
      const dt = 1 / 60;
      let target = dir > 0 ? 0 : S.end, before, worst = 0, worstS = 0;
      rig.jump(target);
      for (let i = 0; i < 240; i++) rig.update(target, dt, 4 + i * dt, false);
      for (let i = 0; i < 6000 && rig.s >= 0; i++) {
        target = Math.min(S.end, Math.max(0, target + dir * speed * dt));
        rig.update(target, dt, 8 + i * dt, false);
        camera.updateMatrixWorld();
        const now = camera.getWorldDirection(new Vector3());
        if (before) {
          const turn = now.angleTo(before) * 180 / Math.PI;
          if (turn > worst) { worst = turn; worstS = rig.s; }
        }
        before = now;
        if (Math.abs(rig.s - target) < 0.01 && (target === 0 || target === S.end)) break;
      }
      assert.ok(worst < 6, `view swings ${worst.toFixed(1)} degrees in one frame at s=${worstS.toFixed(0)} (${speed} m/s, aspect ${aspect.toFixed(2)})`);
      if (speed === 300) console.log(quality, aspect.toFixed(2), dir > 0 ? "down" : "up", "at 300 m/s, worst frame", worst.toFixed(2), "degrees");
    }
    landmarks.dispose();
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
