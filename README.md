# tomascourt.com

My portfolio, told as a trip down a river: from a spring in the Andes, past the places I've worked and the projects I've lit along the way, to the Pacific.

Built by hand with [Astro](https://astro.build) and [Three.js](https://threejs.org). The whole landscape (terrain, water, sky, trees, villages, lanterns) is generated in the browser, with no 3D models to download.

```bash
npm install
npm run dev      # http://localhost:4321
npm run build    # static site in dist/
```

Content (in Spanish and English) lives in `src/content/site.ts`, and the scene in `src/scene/`.
