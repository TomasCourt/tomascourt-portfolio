// Page behaviour: maps scroll position to a place on the river, smooth scrolling, navigation,
// the pitch player, and starting the 3D scene (loaded after the text is already usable).

import { riverAudio } from "./riverAudio";
import Lenis from "lenis";
import "lenis/dist/lenis.css";
import type { PickType, SceneData } from "../scene/landmarks";
import { device, prefersStill } from "../scene/device";
import { S } from "../scene/layout";
import { stills } from "./stills";

interface Anchor {
  y: number;
  s: number;
}

/** Once what is already there is on the screen: preparing the GPU holds everything, this included. */
const painted = () => new Promise<void>((resolve) => requestAnimationFrame(() => {
  setTimeout(resolve, 400);
  try {
    new PerformanceObserver(() => resolve()).observe({ type: "paint", buffered: true });
  } catch { /* the clock will do */ }
}));

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

export async function boot() {
  const root = document.documentElement;
  clearTimeout((window as { loadingGuard?: number }).loadingGuard);
  if (root.classList.contains("loading")) await painted(); // a tab in the background waits here
  const reading = new URLSearchParams(location.search).get("view") === "read";
  const chapters = document.querySelector<HTMLDetailsElement>(".chapters")!;
  const mode = chapters.querySelector<HTMLAnchorElement>(".reading-link")!;
  if (reading) {
    root.classList.add("reading");
    mode.textContent = mode.dataset.river!;
  }
  mode.addEventListener("click", () => {
    const current = storyAnchor();
    mode.href = location.pathname + (reading ? "" : "?view=read") + current;
  });
  document.addEventListener("click", event => {
    if (!chapters.contains(event.target as Node) || (event.target as Element).closest("a")) chapters.open = false;
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && chapters.open) {
      chapters.open = false;
      chapters.querySelector("summary")?.focus();
    }
  });
  const reduced = reading || matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced) root.classList.add("reduced-motion");
  const story = document.getElementById("story")!;

  // ---------------------------------------------------------------------------
  // scroll position -> metres along the river
  let anchors: Anchor[] = [];
  let maxScroll = 1;
  const sectionCenter = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return r.top + window.scrollY + r.height / 2 - window.innerHeight / 2;
  };
  const buildAnchors = () => {
    maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const els = Array.from(story.querySelectorAll<HTMLElement>("[data-s]"));
    const pts = els.map((el) => ({ y: clamp(sectionCenter(el), 0, maxScroll), s: Number(el.dataset.s) }));
    if (pts.length) pts[0].y = 0;
    pts.push({ y: maxScroll, s: Math.max(S.end, pts[pts.length - 1]?.s ?? 0) });
    pts.sort((a, b) => a.y - b.y);
    for (let i = 1; i < pts.length; i++) pts[i].s = Math.max(pts[i].s, pts[i - 1].s);
    anchors = pts;
    layoutRail();
  };
  const sAt = (y: number) => {
    if (!anchors.length) return 0;
    if (y <= anchors[0].y) return anchors[0].s;
    for (let i = 1; i < anchors.length; i++) {
      const a = anchors[i - 1];
      const b = anchors[i];
      if (y <= b.y) {
        const t = b.y > a.y ? (y - a.y) / (b.y - a.y) : 1;
        return a.s + (b.s - a.s) * t;
      }
    }
    return anchors[anchors.length - 1].s;
  };

  // ---------------------------------------------------------------------------
  // smooth scrolling
  const tour = !reduced && new URLSearchParams(location.search).has("riverTour");
  const lenis = reduced || tour ? null : new Lenis({ lerp: 0.085, wheelMultiplier: 0.85, touchMultiplier: 1.3, autoRaf: true });

  const scrollToEl = (el: Element | null) => {
    if (!el) return;
    const target = el as HTMLElement;
    const y = target.id === "top" ? 0 : clamp(sectionCenter(target), 0, maxScroll);
    target.tabIndex = -1;
    target.focus({preventScroll:true});
    if (lenis) {
      const dist = Math.abs(y - window.scrollY);
      lenis.scrollTo(y, { duration: clamp(dist / 6300, 0.35, 1.05) });
    } else {
      window.scrollTo({ top: y, behavior: "auto" });
    }
  };
  document.querySelectorAll<HTMLAnchorElement>("a[data-nav], a.skip").forEach((a) => {
    a.addEventListener("click", (e) => {
      const href = a.getAttribute("href");
      if (!href?.startsWith("#")) return;
      e.preventDefault();
      scrollToEl(document.querySelector(href));
      history.replaceState(null, "", href === "#top" ? location.href.split("#")[0] : href);
    });
  });

  // ---------------------------------------------------------------------------
  // progress rail and active section
  const fill = document.getElementById("rail-fill");
  const marks = Array.from(document.querySelectorAll<HTMLLIElement>(".rail__marks li"));
  const navLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>(".nav a"));
  const curve = (t: number) => 20 + 8*Math.sin(16*t) + 4*Math.sin(29*t);
  const path = Array.from({length:101}, (_,i) => (i ? "L" : "M") + curve(i/100).toFixed(2) + " " + i*4).join(" ");
  fill?.setAttribute("d", path);
  document.getElementById("rail-base")?.setAttribute("d",path);
  function layoutRail() {
    for (const m of marks) {
      const el = document.querySelector<HTMLElement>(m.dataset.target!);
      if (!el) continue;
      const y = clamp(sectionCenter(el), 0, maxScroll);
      m.style.top = `${(y / maxScroll) * 100}%`;
      m.style.left = (curve(y/maxScroll)*2.5) + "%";
      m.dataset.y = String(y);
      m.onclick = () => scrollToEl(el);
    }
    // Until here they were all piled up at the top of the page.
    marks[0]?.parentElement?.classList.add("is-placed");
  }
  function storyAnchor() {
    if (window.scrollY < 40) return "";
    const nearest = Array.from(story.querySelectorAll<HTMLElement>("[data-s][id]"))
      .map(el => ({id:el.id, distance:Math.abs(sectionCenter(el)-window.scrollY)}))
      .sort((a,b) => a.distance-b.distance)[0];
    return nearest ? "#" + nearest.id : location.hash;
  }
  const onScroll = () => {
    const y = window.scrollY;
    if (fill) fill.style.strokeDashoffset = String(1-clamp(y / maxScroll, 0, 1));
    let active = -1;
    marks.forEach((m, i) => {
      if (y + window.innerHeight * 0.3 >= Number(m.dataset.y ?? Infinity)) active = i;
    });
    marks.forEach((m, i) => m.classList.toggle("is-active", i === active));
    navLinks.forEach(a => a.classList.toggle("is-active", a.hash === marks[active]?.dataset.target));
    root.classList.toggle("scrolled", y > 40);
  };
  window.addEventListener("scroll", onScroll, { passive: true });

  // ---------------------------------------------------------------------------
  // cards fade in as they arrive
  if (!reduced && "IntersectionObserver" in window) {
    root.classList.add("reveal-enabled");
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) e.target.classList.toggle("is-visible", e.isIntersecting);
      },
      { rootMargin: "-8% 0px -8% 0px", threshold: 0.08 },
    );
    document.querySelectorAll(".reveal").forEach((el) => io.observe(el));
  } else {
    document.querySelectorAll(".reveal").forEach((el) => el.classList.add("is-visible"));
  }

  // ---------------------------------------------------------------------------
  // pitch player
  const pitchData = JSON.parse(document.getElementById("pitch-data")!.textContent || "{}") as Record<
    string,
    { title: string; src: string; poster: string; aspect: number }
  >;
  const dialog = document.getElementById("player") as HTMLDialogElement;
  const video = document.getElementById("player-video") as HTMLVideoElement;
  let pitchOpener: HTMLElement | null = null;
  const openPitch = (id: string, opener?: HTMLElement | null) => {
    const p = pitchData[id];
    if (!p) return;
    pitchOpener = opener ?? document.querySelector<HTMLElement>(`#pitch-${id} [data-pitch]`) ?? (document.activeElement as HTMLElement | null);
    dialog.classList.toggle("player--tall", p.aspect < 1);
    dialog.setAttribute("aria-label", p.title);
    video.poster = p.poster;
    video.src = p.src;
    dialog.showModal();
    lenis?.stop();
    video.play().catch(() => {});
  };
  const closePitch = () => {
    video.pause();
    video.removeAttribute("src");
    video.load();
    if (dialog.open) dialog.close();
    lenis?.start();
    const opener = pitchOpener;
    pitchOpener = null;
    opener?.focus({ preventScroll: true });
  };
  // project galleries: thumbnails swap the main image
  document.querySelectorAll<HTMLElement>(".project__thumbs").forEach((strip) => {
    const main = strip.parentElement!.querySelector<HTMLImageElement>(".project__img")!;
    strip.querySelectorAll<HTMLButtonElement>("button[data-src]").forEach((b) =>
      b.addEventListener("click", () => {
        main.src = b.dataset.src!;
        strip.querySelectorAll("button").forEach((o) => {
          o.classList.toggle("is-active", o === b);
          o.setAttribute("aria-pressed", String(o === b));
        });
      }),
    );
  });

  // project gallery lightbox
  const lightbox = document.getElementById("lightbox") as HTMLDialogElement;
  const lbImg = document.getElementById("lightbox-img") as HTMLImageElement;
  const lbCaption = document.getElementById("lightbox-caption")!;
  const lbPrev = document.getElementById("lightbox-prev") as HTMLButtonElement;
  const lbNext = document.getElementById("lightbox-next") as HTMLButtonElement;
  let lbItems: string[] = [];
  let lbIndex = 0;
  let lbTitle = "";
  let lbNote = "";
  let lbOpener: HTMLElement | null = null;
  const renderLightbox = () => {
    const src = lbItems[lbIndex];
    if (!src) return;
    lbImg.src = src;
    lbImg.alt = lbNote ? `${lbTitle}: ${lbNote}` : lbTitle;
    const multi = lbItems.length > 1;
    lbPrev.hidden = lbNext.hidden = !multi;
    lbCaption.textContent = [lbTitle, lbNote, multi ? `${lbIndex + 1} / ${lbItems.length}` : ""].filter(Boolean).join(" · ");
  };
  const closeLightbox = () => {
    if (lightbox.open) lightbox.close();
    lbImg.removeAttribute("src");
    lenis?.start();
    const opener = lbOpener;
    lbOpener = null;
    opener?.focus({ preventScroll: true });
  };
  document.querySelectorAll<HTMLButtonElement>("[data-lightbox]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const img = btn.querySelector<HTMLImageElement>(".project__img");
      const currentSrc = img?.getAttribute("src") || "";
      const rawGallery = btn.dataset.gallery;
      lbItems = rawGallery ? (JSON.parse(rawGallery) as string[]) : currentSrc ? [currentSrc] : [];
      lbIndex = Math.max(0, lbItems.indexOf(currentSrc));
      lbTitle = btn.dataset.title || "";
      lbNote = btn.dataset.caption || "";
      lbOpener = btn;
      renderLightbox();
      lightbox.showModal();
      lenis?.stop();
    });
  });
  lbPrev.addEventListener("click", () => {
    if (lbItems.length < 2) return;
    lbIndex = (lbIndex - 1 + lbItems.length) % lbItems.length;
    renderLightbox();
  });
  lbNext.addEventListener("click", () => {
    if (lbItems.length < 2) return;
    lbIndex = (lbIndex + 1) % lbItems.length;
    renderLightbox();
  });
  document.getElementById("lightbox-close")!.addEventListener("click", closeLightbox);
  lightbox.addEventListener("click", (e) => {
    if (e.target === lightbox) closeLightbox();
  });
  lightbox.addEventListener("cancel", (e) => {
    e.preventDefault();
    closeLightbox();
  });
  lightbox.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") lbPrev.click();
    if (e.key === "ArrowRight") lbNext.click();
  });

  document.querySelectorAll<HTMLElement>("[data-pitch]").forEach((b) => b.addEventListener("click", () => openPitch(b.dataset.pitch!, b)));
  document.getElementById("player-close")!.addEventListener("click", closePitch);
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) closePitch();
  });
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    closePitch();
  });

  // ---------------------------------------------------------------------------
  // copy email
  const copy = document.getElementById("copy-email") as HTMLButtonElement | null;
  copy?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(copy.dataset.email!);
      const label = copy.textContent;
      copy.textContent = copy.dataset.copied!;
      setTimeout(() => (copy.textContent = label), 1800);
    } catch {
      location.href = `mailto:${copy.dataset.email}`;
    }
  });

  // ---------------------------------------------------------------------------
  const back = document.getElementById("return-story")!;
  const landscape = (enabled:boolean) => {
    chapters.open = false;
    root.classList.toggle("landscape", enabled);
    story.inert = enabled;
    if (enabled) back.focus({preventScroll:true});
    else chapters.querySelector("summary")?.focus({preventScroll:true});
  };
  document.getElementById("landscape")!.onclick = () => landscape(true);
  back.onclick = () => landscape(false);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && root.classList.contains("landscape")) landscape(false);
  });
  document.getElementById("scene")!.addEventListener("webglcontextlost", () => {
    if (root.classList.contains("landscape")) landscape(false);
  });
  const language = document.querySelector<HTMLAnchorElement>("a[hreflang]")!;
  language.addEventListener("click", () => {
    language.search = reading ? "?view=read" : "";
    language.hash = storyAnchor();
  });
  if (!reading) riverAudio(dialog, () => sAt(window.scrollY)/S.end);

  // layout changes (fonts, images, resize) move the anchors
  buildAnchors();
  onScroll();
  new ResizeObserver(() => {
    buildAnchors();
    onScroll();
  }).observe(story);
  document.fonts?.ready.then(buildAnchors);
  window.addEventListener("load", buildAnchors);
  const entry = document.getElementById(location.hash.slice(1));
  if (entry && story.contains(entry)) {
    const align = () => {
      buildAnchors();
      const y = entry.id === "top" ? 0 : clamp(sectionCenter(entry),0,maxScroll);
      window.scrollTo(0,y);
      if (lenis) lenis.scrollTo(y,{immediate:true,force:true});
    };
    align();
    const initialY = window.scrollY;
    document.fonts?.ready.then(() => { if (Math.abs(window.scrollY-initialY)<2) align(); });
  }

  // ---------------------------------------------------------------------------
  // the 3D river
  const loader = document.getElementById("loader")!;
  const bar = document.getElementById("loader-bar");
  /** Uncovers the page. */
  const arrive = () => {
    if (!root.classList.contains("loading")) return;
    root.classList.remove("loading");
    lenis?.start();
    setTimeout(() => loader.remove(), 900);
  };
  const canvas = document.getElementById("scene") as HTMLCanvasElement;
  if (reading) return arrive();
  if (root.classList.contains("loading")) lenis?.stop();
  const data = JSON.parse(document.getElementById("scene-data")!.textContent || "{}") as SceneData;
  const onPick = (type: PickType, id: string) => {
    if (root.classList.contains("landscape")) return;
    if (type === "pitch") return openPitch(id);
    const target =
      type === "company" ? `#job-${id}` : type === "project" ? `#project-${id}` : "#contacto";
    scrollToEl(document.querySelector(target));
  };

  const place = () => sAt(window.scrollY);
  const query = new URLSearchParams(location.search);
  const button = document.getElementById("start-river") as HTMLButtonElement;
  let noStills = () => {};
  const startRiver = () => {
    // 20 s after opening the page, better the text over a picture than more waiting. The river
    // still comes in when it is ready. A tab that was in the background gets a few seconds.
    const failsafe = setTimeout(arrive, Math.max(6000, 20000 - performance.now()));
    import("../scene/main")
    .then(({ startScene }) =>
      startScene({
        canvas,
        data,
        getTargetS: place,
        onPick,
        onProgress: (p) => {
          if (bar) bar.style.transform = `scaleX(${p})`;
        },
      }),
    )
    .then((scene) => {
      window.addEventListener("pagehide", e => { if (!e.persisted) scene.dispose(); });
      clearTimeout(failsafe);
      if (root.classList.contains("loading")) document.querySelector(".river-cover")!.remove();
      root.classList.add("scene-ready");
      root.classList.remove("still");
      button.hidden = true;
      noStills();
      requestAnimationFrame(arrive);
      if (tour) {
        let start = performance.now();
        const cancel = new AbortController();
        const stop = () => cancel.abort();
        for (const event of ["wheel","pointerdown","keydown","pagehide","visibilitychange"])
          window.addEventListener(event, stop, {signal:cancel.signal, passive:true});
        const step = (now:number) => {
          if (cancel.signal.aborted) return;
          const t = clamp((now-start)/60000,0,1);
          window.scrollTo(0,maxScroll*(1-Math.abs(2*t-1)));
          if (t < 1) requestAnimationFrame(step);
          else { canvas.dataset.tour = "finished"; stop(); }
        };
        requestAnimationFrame(step);
      }
    })
    .catch((err) => {
      console.error("[river] scene failed", err);
      clearTimeout(failsafe);
      root.classList.add("no-webgl");
      button.hidden = true;
      noStills = stills(place, false);
      arrive();
    });
  };

  // The river moves, weighs a megabyte and needs a GPU. Whoever saves data, asked for less motion
  // or has no GPU gets pictures, and the choice.
  let chosen = false;
  try { chosen = localStorage.getItem("river-3d") === "on"; } catch { /* storage may be blocked */ }
  await painted();
  if (chosen || query.has("riverStats") || query.has("riverTier") || !prefersStill()) return startRiver();
  root.classList.add("still");
  arrive();
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  noStills = stills(place, Boolean(connection?.saveData));
  if (!device().gpu) return;
  button.hidden = false;
  button.addEventListener("click", () => {
    try { localStorage.setItem("river-3d", "on"); } catch { /* it will ask again */ }
    button.disabled = true;
    button.textContent = button.dataset.wait!;
    startRiver();
  });
}
