// @ts-check
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://tomascourt.com",
  trailingSlash: "ignore",
  build: { inlineStylesheets: "auto" },
  vite: {
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes("node_modules/three")) return "three-vendor";
            if (id.includes("treePack") || id.includes("propPack")) return "scene-packs";
          },
        },
      },
    },
  },
});
