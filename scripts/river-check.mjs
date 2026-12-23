// Run with node scripts/river-check.mjs after npm ci. No browser or GPU required.
// Transpile in a private folder so Node can resolve the same Three installation as Astro.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { Frustum, Matrix4, PerspectiveCamera, TextureLoader, Vector3 } from "three";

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
  const { terrainJobs, terrainMesh, terrainDetail, gridIndex, createTerrainMaterial } = await get("terrain");
  const { buildVegetation, deal, scatter, forestSpecies, disposeForest } = await get("vegetation");
  const { Flora, plant, FLORA_KEYS } = await get("flora");
  const { S } = await get("layout");
  const { S_MIN, heightAt, terrainZones } = await get("river");
  const { initWasmAssets, SPECIES, PROP_KEYS, wasmHeightAt, syncZonesToWasm, wasmProp } = await get("wasmAssets");
  await initWasmAssets();
  await (await get("nature")).initHeadland();

  // Canvas labels are irrelevant to projection. Avoid any real network requests.
  const ctx = {
    createLinearGradient: () => ({ addColorStop() {} }),
    fillRect() {}, strokeRect() {}, fillText() {}, measureText: () => ({ width: 10 }),
    beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {}, closePath() {}, fill() {}, stroke() {},
  };
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  TextureLoader.prototype.load = () => {};
  globalThis.Image = class { decode() { return new Promise(() => {}); } };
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
    for (const _ of landmarks.build());
    const water = createWaterMaterial(), atmosphere = createAtmosphere();
    const river = buildRiver(water,quality);
    const sea = buildSea(water,quality);
    assert.ok(sea.geometry.attributes.position.array.every(Number.isFinite));
    let maxRatio = 0;
    for (let s=0; s<=S.end; s+=4) {
      sampleAtmosphere(s,atmosphere);
      waterRange(river,s,atmosphere.fogFar);
      let drawn = 0, whole = 0;
      for (const { geometry } of river.children) {
        const {start,count} = geometry.drawRange;
        assert.ok(start>=0 && count>=0 && start+count<=geometry.index.count && count%3===0);
        drawn += count;
        whole += geometry.index.count;
      }
      assert.ok(drawn > 0);
      maxRatio = Math.max(maxRatio,drawn/whole);
    }
    assert.ok(maxRatio<0.7);
    console.log(quality,"max river index use", (100*maxRatio).toFixed(1)+"%");
    {
      // Every quad is in one of the two strips, and the opaque one never reaches water that blends.
      const [deep, banks] = river.children.map(m => m.geometry.index.array);
      const { aDepth, aHead, position } = river.children[0].geometry.attributes;
      const across = 18, rows = position.count / (across + 1);
      assert.equal(deep.length + banks.length, (rows - 1) * across * 6);
      assert.ok(deep.every(i => aDepth.array[i] > 0.41 && aHead.array[i] > 0.24), "opaque water where the bed should show");
      assert.ok(deep.length > 0.3 * banks.length, "hardly any opaque water");
    }
    const lamp = landmarks.pois.find(p => p.s === S.mouth).pos;
    const jobs = terrainJobs(quality);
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
        assert.deepEqual(result.grove,buildVegetation(quality,...band));
      } else {
        assert.deepEqual(result.ground,jobs.find(j=>j.s===result.s).build());
      }
    };
    // The test shares the river module, so registerZones has already populated it.
    self.onmessage({data:{quality,groves,centers,zones:[]}});
    assert.ok(ended && !waiting.size);
    console.log(quality, centers.length, "transferred terrain and vegetation batches match");
    // Detail levels of the ground. Every inner edge is shared by two triangles and the outline
    // keeps all its vertices, so there are no holes inside a stretch or between neighbours.
    for (const [rows, cols] of [[71, 147], [43, 99], [24, 147], [6, 9]]) for (const step of [1, 2, 4]) {
      const index = gridIndex(rows, cols, step).array, edges = new Map();
      let area = 0;
      for (let i = 0; i < index.length; i += 3) {
        const t = [index[i], index[i + 1], index[i + 2]];
        const [a, b, c] = t.map(v => [Math.floor(v / cols), v % cols]);
        const twice = (b[1] - a[1]) * (c[0] - a[0]) - (c[1] - a[1]) * (b[0] - a[0]);
        assert.ok(twice > 0, `flipped or empty triangle at ${rows}x${cols}/${step}`);
        area += twice / 2;
        for (let k = 0; k < 3; k++) {
          const e = [t[k], t[(k + 1) % 3]].sort((x, y) => x - y).join();
          edges.set(e, (edges.get(e) ?? 0) + 1);
        }
      }
      assert.equal(area, (rows - 1) * (cols - 1));
      const open = [...edges].filter(([, n]) => n === 1).map(([e]) => e.split(",").map(Number));
      assert.ok([...edges.values()].every(n => n <= 2));
      const across = open.filter(([a, b]) => Math.floor(a / cols) === Math.floor(b / cols));
      assert.equal(across.length, 2 * (cols - 1), "the ends of a stretch must keep every column");
      assert.ok(across.every(([a]) => a < cols || a >= (rows - 1) * cols));
    }
    const terrainMaterial = createTerrainMaterial();
    const chunks = jobs.map(job => terrainMesh(terrainMaterial, job.build(), job.s));
    for (const { geometry } of chunks) {
      for (const attr of Object.values(geometry.attributes)) assert.ok(attr.array.every(Number.isFinite));
      const bytes = Object.values(geometry.attributes).reduce((sum, a) => sum + a.array.byteLength, 0);
      assert.ok(bytes < 512 * 1024, `a stretch of ground uploads ${bytes} bytes at once`);
    }
    // Planting: nothing lost or repeated on the way to the texture.
    const planted = groves.map(band => scatter(quality, ...band));
    const batches = [...planted.map(plant), plant(deal(landmarks.crags()))];
    planted.forEach((planting, g) => {
      const { texels, cells } = batches[g];
      const count = planting.reduce((sum, { poses }) => sum + poses.length / 16, 0);
      assert.equal(texels.length, count * 16);
      let next = 0;
      for (let c = 0; c < cells.length; c += 8) {
        assert.equal(cells[c + 5], next);
        next += cells[c + 6];
        const { key, poses } = planting.find(p => p.key === FLORA_KEYS[cells[c + 4]]);
        for (let i = cells[c + 5]; i < next; i++) {
          assert.ok(Math.hypot(texels[i * 16 + 3] - cells[c], texels[i * 16 + 7] - cells[c + 1], texels[i * 16 + 11] - cells[c + 2]) <= cells[c + 3] + 1e-3, "piece outside its cell " + key);
          assert.ok(texels[i * 16 + 15] > 0);
        }
        assert.ok(poses.length);
      }
      assert.equal(next, count);
    });
    const flora = new Flora(forestSpecies(), quality === "high" ? 23040 : 7680, true);
    batches.forEach(batch => flora.add(batch));
    assert.equal(flora.pieces, batches.reduce((sum, b) => sum + b.texels.length / 16, 0));
    assert.ok(flora.pieces <= (quality === "high" ? 23040 : 7680), "the pose texture has to grow while loading");
    {
      // Triangles in view along the whole river, counted without a GPU.
      const [aspect, height, tier, budget] = quality === "high" ? [16 / 10, 900, 2, 450000] : [390 / 844, 844, 1, 150000];
      const camera = new PerspectiveCamera(aspect < 0.8 ? 68 : 55, aspect, 0.5, 7000);
      const rig = new CameraRig(camera, landmarks.pois), view = new Frustum(), clip = new Matrix4();
      let worst = 0, worstS = 0, moved = 0, passes = 0;
      for (let s = 0; s <= S.end; s += 4) {
        rig.jump(s);
        rig.update(s, 1 / 60, 0, true);
        flora.update(camera, height, tier);
        view.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        let triangles = 0;
        for (const mesh of flora.group.children) {
          if (!mesh.visible || mesh.name.endsWith("cast")) continue;
          const { geometry } = mesh, n = geometry.instanceCount, { array, updateRanges } = geometry.attributes.aPiece;
          assert.ok(n < array.length, `${mesh.name} runs out of room at s=${s}`);
          assert.equal(new Set(array.subarray(0, n)).size, n, "a piece is drawn twice");
          triangles += n * geometry.index.count / 3;
          moved += updateRanges.reduce((sum, r) => sum + r.count * 4, 0);
        }
        passes++;
        for (const chunk of chunks) {
          if (Math.abs(chunk.userData.s - s) > 1470 || !view.intersectsBox(chunk.geometry.boundingBox)) continue;
          terrainDetail(chunk, camera.position, tier);
          triangles += chunk.geometry.index.count / 3;
        }
        triangles += river.children.reduce((sum, { geometry }) => sum + geometry.drawRange.count / 3, 0);
        if (s > 1950) triangles += sea.geometry.index.count / 3;
        if (triangles > worst) { worst = triangles; worstS = s; }
      }
      assert.ok(worst < budget, `${Math.round(worst / 1000)}k triangles at s=${worstS}, over ${budget / 1000}k`);
      console.log(quality, "at most", Math.round(worst / 1000) + "k triangles, at s=" + worstS, "· lists upload", Math.round(moved / passes / 1024 * 10) / 10, "KB per pass");
    }
    flora.dispose();
    disposeForest();
    console.log(quality, SPECIES.length, "species planted, culled and detailed");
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
