// Shared decoder for Blender-packed indexed meshes (millimetre int16 XYZ + sRGB bytes + uint16 indices).
import { BufferAttribute, BufferGeometry, Color } from "three";

export function decodeSpecimen(encoded: string): BufferGeometry {
  const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  const src = new DataView(bytes.buffer);
  const count = src.getUint16(0, true);
  const pos = new Float32Array(count * 3);
  const tint = new Float32Array(count * 3);
  const color = new Color();
  let offset = 2;
  for (let i = 0; i < count; i++, offset += 9) {
    for (let j = 0; j < 3; j++) pos[3 * i + j] = src.getInt16(offset + 2 * j, true) * 0.001;
    color
      .setRGB(bytes[offset + 6] / 255, bytes[offset + 7] / 255, bytes[offset + 8] / 255)
      .convertSRGBToLinear()
      .toArray(tint, i * 3);
  }
  const indices = new Uint16Array((src.byteLength - offset) / 2);
  for (let i = 0; i < indices.length; i++) indices[i] = src.getUint16(offset + 2 * i, true);
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(pos, 3));
  geo.setAttribute("color", new BufferAttribute(tint, 3));
  geo.setIndex(new BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  return geo;
}
