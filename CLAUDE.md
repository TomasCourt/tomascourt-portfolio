# tomascourt.com

Tomás Court's portfolio: a scroll-driven trip down a river in 3D. The river starts at a spring in the Andes and ends at a lighthouse on the Pacific. Each stretch of the river is a chapter:

| Stretch | Chapter |
|---|---|
| The spring | Who I am |
| The ravines and waterfalls | Who I've been (milestones) |
| The docks: villages, a river station (CSIRO) and a footbridge (consulting) | Experience |
| The current | How I work |
| Lanterns on the water | Projects |
| Open-air cinema screens | Early pitches |
| Out to sea | Away from the code |
| The mouth and lighthouse | Contact |

## Stack and commands

- Astro 7 (static), vanilla Three.js r187 in TypeScript, Lenis for smooth scroll.
- Fonts: Fraunces and Geist, via @fontsource. No CSS framework.
- `npm run dev`, `npm run build` (outputs to `dist/`), `npx tsc --noEmit -p .`.
- The build warns about a chunk over 500 kB. That chunk is three.js, loaded with a dynamic import, so the warning is expected.

## Where things live

- `src/content/site.ts` holds all the copy, in Spanish and English (`{ es, en }`), plus experience, projects and pitches. Edit content here, not in the markup.
- `src/components/Portfolio.astro` is the whole page. It is shared by `src/pages/index.astro` (es) and `src/pages/en/index.astro` (en).
- `src/scripts/app.ts` handles scroll, nav, the pitch player and project galleries, and lazy-loads the scene.
- `src/scene/` contains the 3D scene:
  - `river.ts`: the river path and `heightAt(s, v)`, the single source of truth for the ground.
  - `atmosphere.ts`: time of day keyed by place on the river.
  - `landmarks.ts`: villages, lanterns, screens and the lighthouse.
  - `camera.ts`: the boat camera.
  - `main.ts`: bootstrap, shader warm-up, render loop and picking.
  - `quality.ts`: picks the quality level from frame and GPU times.
  - `files.ts`: addresses of the scene's files, with content hashes, and the list the opening view needs. Load scene files through its `request`: the page's head has already asked for that list.
  - `assets.ts`: the atlases. It opens with half-size ones and brings in the full ones later.
  - `flora.ts`: draws everything planted, with its level of detail. `vegetation.ts` describes the species.
  - `nature.ts`: reads the plants and stones modelled by `blender/assets/nature.py`, and holds their materials.
  - `device.ts`: what the device is, and when to show pictures instead of the 3D river.
  - `noise.ts`, `post.ts`, `look.ts`: noise baked once, the single pass that finishes the picture, and its colour curve.
- Loading screen: an inline script in `Base.astro` puts `loading` on `<html>` before the first paint and starts every download. `app.ts` takes it away with the first 3D picture, if the scene fails, or 20 s after opening the page. While it is on, the page is covered and does not scroll.
- `src/scripts/stills.ts` swaps the fixed pictures by chapter for readers who prefer less motion, save data or have no GPU.
- `docs/rio-de-tomas.md` has the commands to rebuild the models, the water and the atlases, and the measurements. Every material must exist before `warmUp`, or a shader compiles mid-trip and freezes a frame.
- `/?riverTier=0..3` holds a quality level. `/?riverStats&riverTour` measures the machine it runs on.
- `docs/content-sources.md` records where every piece of content came from and the decisions made about it. Update it when Tomás sends new material.

## The river coordinate system

- `s` is metres downstream from the spring.
- `v` is metres across; positive is the right bank looking downstream.
- -Z is west (the Pacific) and +Z is east (the Andes).
- `src/scene/layout.ts` holds the `S` positions. They place both the 3D objects and the HTML sections: each section carries `data-s`, and scrolling a section to the middle of the screen brings the boat to that point.
- To add a section, give it a `data-s` between its neighbours. The scroll mapping picks it up on its own.
- The terrain mesh spans ±180 m. Upstream of the first bend (s < 135), where the river is straight, it widens to frame the mountains. Keep river arcs wider than the half-span, or the mesh folds.

## Media

- Originals stay out of the repo, in `media-src/` (gitignored).
- Encode with ffmpeg: H.264 720p for videos, short muted loops for the cinema screens, and JPEG at most 1600 px wide for images.
- Strip metadata (`-map_metadata -1`), especially from phone photos.

## Content rules from Tomás

- His phone number is shown once, in the contact card (`profile.phone` in `site.ts`), and in the CV PDF. He approved both on 2026-12-07. Do not add it anywhere else, such as the JSON-LD or the meta tags.
- Do not publish the scanned degree certificates from the old `personal-web` repo.
- Amway: he asked for it to be removed completely (2026-12-07). Do not mention it anywhere on the site, even if it shows up in his CV or LinkedIn.
- Un Pituto: do not compare it with other products, and do not mention his coworkers' projects.
- The Right Life: reveal little. Its images are AI-generated concept art and must stay labelled as concept art.
- Lontra: no link while it is in private beta. Do not name the AI provider, prices or user numbers, do not say it reads email, and do not say it applies "on its own".

## Deploy

- Vercel, in Tomás's personal Hobby account, team scope `didactate`, the same one as the Lontra project. Never create another Vercel account or team.
- Domains: `tomascourt.com` (apex) and `www.tomascourt.com`. DNS is on Cloudflare: @ and www are DNS-only (grey cloud).
- Never touch the `lontra`, `mailer` or `_dmarc` records, or the mailer MX/TXT records.
- Lontra lives at `lontra.tomascourt.com` in its own repo (`TomasCourt/new-job-project`).
