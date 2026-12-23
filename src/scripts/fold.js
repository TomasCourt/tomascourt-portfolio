// Folds the long details of each card on narrow screens. It is inlined right after the story, so
// it runs before the first paint: done later, everything below the first card moved.
if (new URLSearchParams(location.search).get("view") !== "read") {
  const narrow = matchMedia("(max-width: 720px)");
  const es = document.documentElement.lang.startsWith("es");
  document.querySelectorAll(".job__bullets, .project__status, #como-trabajo .chips").forEach((el, i) => {
    const details = document.createElement("div");
    details.id = "details-" + i;
    const more = document.createElement("button");
    more.type = "button";
    more.className = "expand";
    more.setAttribute("aria-controls", details.id);
    const isStack = el.closest("#como-trabajo") !== null;
    if (el.matches(".job__bullets[data-keep-first]") && el.children.length > 1) {
      const extra = document.createElement("ul");
      extra.className = "job__bullets job__bullets--extra";
      while (el.children.length > 1) extra.append(el.children[1]);
      el.after(more, details);
      details.append(extra);
    } else {
      const tags = el.nextElementSibling;
      el.before(more, details);
      details.append(el);
      if (tags?.matches(".chips")) details.append(tags);
    }
    let expanded = false;
    const refresh = () => {
      more.hidden = !narrow.matches;
      details.hidden = narrow.matches && !expanded;
      more.setAttribute("aria-expanded", String(!details.hidden));
      more.textContent = isStack
        ? expanded ? (es ? "Ocultar tecnologías −" : "Hide stack −") : (es ? "Ver tecnologías +" : "Show stack +")
        : expanded ? (es ? "Ver menos −" : "Show less −") : (es ? "Ver detalles +" : "Show details +");
    };
    more.onclick = () => { expanded = !expanded; refresh(); };
    narrow.addEventListener("change", refresh);
    refresh();
  });
}
