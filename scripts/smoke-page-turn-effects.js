// Run with Orca eval --expression "$(cat scripts/smoke-page-turn-effects.js)"
// in a disposable local Minerva tab. This changes reader preferences and progress.
(async () => {
  const expected = {
    instant: [],
    slide: ["minerva-page-slide-out", "minerva-page-slide-in"],
    fade: ["minerva-page-fade-out", "minerva-page-stay"],
    cover: ["minerva-page-stay", "minerva-page-cover-in"],
    flip: ["minerva-page-flip-out", "minerva-page-flip-in"],
    book: ["minerva-page-curl-out", "minerva-page-stay"],
  };
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  async function waitFor(read) {
    for (let attempt = 0; attempt < 100; attempt++) {
      const value = read();
      if (value) return value;
      await sleep(35);
    }
    throw new Error("El lector o los ajustes no terminaron de cargar");
  }

  const settingsKey = "reader.settings";
  const original = localStorage.getItem(settingsKey);
  const originalRoute = location.hash;
  const root = document.documentElement;
  const results = [];
  try {
    for (const [kind, animations] of Object.entries(expected)) {
      location.hash = "#/ajustes";
      const option = await waitFor(() => document.querySelector(`[data-page-animation="${kind}"]`));
      option.click();
      await waitFor(() => JSON.parse(localStorage.getItem(settingsKey))?.pageTurn === kind);
      location.hash = "#/libro/demo-1";
      const currentView = () => {
        const reader = document.querySelector("foliate-view");
        return reader?.lastLocation?.cfi && reader;
      };
      for (const [direction, label, method] of [
        ["right", "Avanzar", "goRight"],
        ["left", "Retroceder", "goLeft"],
      ]) {
        const view = await waitFor(currentView);
        const before = view.lastLocation.cfi;
        const seen = new Set();
        const pivots = new Set();
        let phase = null;
        let navigationCount = 0;
        const go = view[method];
        view[method] = function () {
          navigationCount++;
          return go.call(this);
        };
        const button = document.querySelector(`button[aria-label="${label}"]`);
        button.click();
        const deadline = performance.now() + 1300;
        while (performance.now() < deadline) {
          await sleep(16);
          if (root.dataset.pageTurn !== kind) continue;
          phase = root.dataset.pageTurnZone;
          for (const side of ["old", "new"]) {
            const style = getComputedStyle(root, `::view-transition-${side}(minerva-page)`);
            for (const name of style.animationName.split(", ")) {
              if (name.startsWith("minerva-page-")) seen.add(name);
            }
            if (side === "old" && seen.has(style.animationName)) {
              const x = style.transformOrigin.split(" ")[0];
              const width = parseFloat(style.width);
              if (x.endsWith("%")) pivots.add(parseFloat(x));
              else if (width > 0) pivots.add(Math.round(100 * parseFloat(x) / width));
            }
          }
        }
        view[method] = go;
        const expectedNames = animations.map((name) => direction === "left" && kind === "cover" && name.endsWith("cover-in")
          ? `${name}-reverse`
          : direction === "left" && kind === "book" && name.endsWith("curl-out")
            ? `${name}-reverse`
            : name);
        const expectedPivot = kind === "flip" ? 50 :
          kind === "book" ? (direction === "right" ? 0 : 100) : null;
        const after = currentView()?.lastLocation.cfi;
        const pass = navigationCount === 1 && Boolean(after) && before !== after &&
          !root.dataset.pageTurn && (animations.length === 0 || phase === direction) &&
          (expectedPivot === null || pivots.has(expectedPivot)) &&
          seen.size === expectedNames.length && expectedNames.every((name) => seen.has(name));
        results.push({ kind, direction, animations: [...seen], pivots: [...pivots], navigationCount, pass });
      }
    }
    return { width: innerWidth, height: innerHeight, pass: results.every((entry) => entry.pass), results };
  } finally {
    if (original === null) localStorage.removeItem(settingsKey);
    else localStorage.setItem(settingsKey, original);
    location.hash = originalRoute;
  }
})()
