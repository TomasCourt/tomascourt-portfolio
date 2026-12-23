// Writes the ground under the lighthouse to blender/assets/headland.json, so that Blender can model
// the rock that covers it. Run it again if the river, the lighthouse or its plot move.
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { Vector3 } from "three";

const tmp = mkdtempSync(resolve(".headland-"));
try {
  for (const dir of ["src/scene", "src/content"]) for (const name of readdirSync(dir).filter((n) => n.endsWith(".ts"))) {
    const code = ts.transpileModule(readFileSync(join(dir, name), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    writeFileSync(join(tmp, name.replace(/\.ts$/, ".mjs")), code.replace(/from "(\.\/[\w.]+)"/g, 'from "$1.mjs"'));
  }
  const get = (name) => import(pathToFileURL(join(tmp, name + ".mjs")).href);
  const { registerZones, lighthouseFrame, lighthouseV } = await get("landmarks");
  const { heightAt, frameAt, waterLevel } = await get("river");
  const { S } = await get("layout");
  const { milestones, experience, visibleProjects, pitches } = await get("site");
  registerZones({ milestones, projects: visibleProjects, pitches, companies: experience });
  const frame = lighthouseFrame(), back = frame.clone().invert(), p = new Vector3();
  const v0 = lighthouseV(), step = 2, grid = [];
  const along = [-64, 46], across = [-58, 30];
  for (let ds = along[0]; ds <= along[1]; ds += step) for (let dv = across[0]; dv <= across[1]; dv += step) {
    const s = S.lighthouse + ds, v = v0 + dv, f = frameAt(s);
    p.set(f.x + f.rx * v, heightAt(s, v), f.z + f.rz * v).applyMatrix4(back);
    grid.push(...p.toArray().map((n) => Math.round(n * 100) / 100));
  }
  const water = Math.round((waterLevel(S.lighthouse) - frame.elements[13]) * 100) / 100;
  writeFileSync("blender/assets/headland.json", JSON.stringify({ rows: (along[1] - along[0]) / step + 1, columns: (across[1] - across[0]) / step + 1, water, grid }));
  console.log("headland.json", grid.length / 3, "points, water at", water);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
