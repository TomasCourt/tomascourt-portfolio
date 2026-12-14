// The opening view is built locally. Transfer the remaining buffers without
// copying them. The main thread can still take over after a navigation jump.
import { addZone, type Zone } from "./river";
import { terrainJobs, createTerrainMaterial, type Quality } from "./terrain";

type Request = { quality: Quality; zones: Zone[]; centers: number[] };
const worker = self as unknown as {
  onmessage: (e: MessageEvent<Request>) => void;
  postMessage: (data: unknown, transfer: Transferable[]) => void;
};
worker.onmessage = ({ data }) => {
  data.zones.forEach(addZone);
  const jobs = terrainJobs(createTerrainMaterial(), data.quality);
  for (const s of data.centers) {
    const job = jobs.find(j => j.s === s);
    if (!job) continue;
    const g = job.build().geometry;
    const { position, color, normal } = g.attributes;
    const arrays = [position.array, color.array, normal.array, g.index!.array];
    worker.postMessage({ s, arrays }, arrays.map(a => a.buffer as ArrayBuffer));
  }
  worker.postMessage(null, []);
};
