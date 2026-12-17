// The opening view is built locally. Transfer the remaining buffers without
// copying them. The main thread can still take over after a navigation jump.
import { addZone, terrainZones, type Zone } from "./river";
import { terrainJobs, createTerrainMaterial, type Quality } from "./terrain";
import { scatter } from "./vegetation";
import { initWasmAssets, isWasmReady, syncZonesToWasm } from "./wasmAssets";

type Request = { groves: [number, number][]; quality: Quality; zones: Zone[]; centers: number[] };
const worker = self as unknown as {
  onmessage: (e: MessageEvent<Request>) => void;
  postMessage: (data: unknown, transfer: Transferable[]) => void;
};

function run(data: Request) {
  data.zones.forEach(addZone);
  syncZonesToWasm(terrainZones());
  const jobs = terrainJobs(createTerrainMaterial(), data.quality);
  for (const s of data.centers) {
    const band = data.groves.find(([a, b]) => (a + b) / 2 === s);
    if (band) {
      const grove = scatter(data.quality, band[0], band[1]);
      worker.postMessage({ s, grove }, grove.flatMap((g) => [g.poses.buffer as ArrayBuffer, g.colors.buffer as ArrayBuffer]));
      continue;
    }
    const job = jobs.find((j) => j.s === s);
    if (!job) continue;
    const g = job.build().geometry;
    const { position, color, normal } = g.attributes;
    const arrays = [position.array, color.array, normal.array, g.index!.array, g.attributes.aBiome.array];
    worker.postMessage({ s, arrays }, arrays.map((a) => a.buffer as ArrayBuffer));
  }
  worker.postMessage(null, []);
}

worker.onmessage = ({ data }) => {
  if (isWasmReady()) run(data);
  else initWasmAssets().then(() => run(data));
};
