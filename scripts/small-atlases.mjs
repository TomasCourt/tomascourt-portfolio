// Half-size copies of the texture atlases. They are what the scene opens with, and all a phone gets.
// Run it after changing an atlas: node scripts/small-atlases.mjs
import sharp from "sharp";

for (const name of ["river-ground.jpg", "river-ground-pbr.webp", "river-craft.webp", "river-craft-pbr.webp"]) {
  const to = `public/media/${name.replace(/\.\w+$/, "-s.webp")}`;
  const { size } = await sharp(`public/media/${name}`).resize(512, 512).webp({ quality: 74, effort: 6, smartSubsample: true }).toFile(to);
  console.log(to, size);
}
