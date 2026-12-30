// The scene's scripts get their names at the end of the build, once the pages are written. This puts
// them in the page's head (Base.astro), so that they start to download with the page.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const MARK = "__SCENE_SCRIPTS__";

export function sceneScripts() {
  return {
    name: "scene-scripts",
    hooks: {
      "astro:build:done": ({ dir, pages }) => {
        const files = readdirSync(new URL("_astro/", dir));
        const names = ["main.", "three-vendor."].map((start) => {
          const found = files.filter((f) => f.startsWith(start) && f.endsWith(".js"));
          if (found.length !== 1) throw new Error(`scene-scripts: expected one ${start}*.js, found ${found.length}`);
          return `/_astro/${found[0]}`;
        });
        for (const { pathname } of pages) {
          const page = fileURLToPath(new URL(`${pathname}index.html`, dir));
          const html = readFileSync(page, "utf8");
          if (!html.includes(MARK)) throw new Error(`scene-scripts: ${page} does not ask for the scripts`);
          writeFileSync(page, html.replace(MARK, names.join(" ")));
        }
      },
    },
  };
}
