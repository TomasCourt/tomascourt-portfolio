# tomascourt.com

My portfolio, told as a trip down a river: from a spring in the Andes, past the places I've worked and the projects I've lit along the way, to the Pacific.

Built with [Astro](https://astro.build) and [Three.js](https://threejs.org). The browser builds the river and its surroundings using procedural geometry, textures and Blender specimens packed in `src/scene/treePack.ts` (`scripts/forest.py`) and `src/scene/propPack.ts` (`scripts/props.py`).

**[El río de Tomás · visión, guía técnica, auditoría visual y plan de siete sprints](docs/rio-de-tomas.md)** · [QA](docs/river-qa.md)

Open `docs/recorrido/index.html` locally to compare 32 stops on desktop and mobile. This self-contained audit is separate from the published site.

Use Node 24 LTS and npm. Blender is optional unless you regenerate the models.

```bash
npm ci
npm run test:river
npm run dev      # http://localhost:4321
npm run build    # static site in dist/
npm run preview
```

Content (in Spanish and English) lives in `src/content/site.ts`, and the scene in `src/scene/`.
