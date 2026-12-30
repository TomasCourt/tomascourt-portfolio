# River checks

Run `npm ci`, `npm run test:river` and `npm run build`. Serve the production output with `npm run preview`. Use the URL printed by Astro.

The Node suite exercises both quality presets, five camera aspect ratios (`360×800`, `390×844`, `430×932`, `16:9`, `2.3`), all content stop projections (milestones, docks, lanterns, cinema screens and lighthouse), frame pacing, terrain transfers, vegetation detail changes, every C++ prop, the triangles in view along the whole river, and water draw ranges. It does not measure GPU time.

## Browser pass

- On a cold load, check that the loading screen is the first thing painted and that it leaves with the first 3D frame, with no blank or half-drawn page in between. Test both languages, a direct link to the contact section, a reload halfway down, and the ways out: a blocked `river_assets.wasm`, no JavaScript, reduced motion and a very slow network (the text shows after 20 s).
- On a phone, swipe up and down with real touch gestures. Every swipe has to move the page.
- Add `?riverStats&riverTour` to the root URL. The camera travels out and back over 60 seconds. Leave the tab visible. Input cancels the run. Reduced motion disables it.
- The last line shows active frame rate, the 95th percentile frame interval and peak draw calls for sampled frames. The first frame and frames forced by loading are excluded from that sample. Values are also available in the canvas dataset. Nothing is uploaded.
- Test a second pass on a warm device. Compare the geometry and texture counts at the same points on each pass. These counts do not measure GPU memory.
- Check `?riverStats` manually with touch scrolling, a chapter jump, landscape mode, audio on and a pitch playing. Confirm that opening the player silences the river, and that Escape restores the story. Check reduced motion, WebGL loss and `?view=read`.
- Target 30 fps on mobile and 60 fps on desktop. Watch for sustained counts over 100 calls on mobile or 200 on desktop. Measure real interactions separately. The panel's maximum event duration is not INP.
- Check LCP ≤ 2.5 s, CLS ≤ 0.1 and INP ≤ 200 ms on the production build with representative devices. A synthetic tour alone cannot establish these field metrics.
