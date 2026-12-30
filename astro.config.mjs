// @ts-check
import { defineConfig } from "astro/config";
import { assetHashes } from "./scripts/asset-hashes.mjs";
import { sceneScripts } from "./scripts/scene-scripts.mjs";

export default defineConfig({
  site: "https://tomascourt.com",
  trailingSlash: "ignore",
  build: { inlineStylesheets: "always" },
  integrations: [sceneScripts()],
  vite: {
    // Read by src/scene/assets.ts, so that these files can be cached for good.
    define: { __ASSET_HASHES__: JSON.stringify(assetHashes()) },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes("node_modules/three")) return "three-vendor";
          },
        },
      },
    },
  },
});
