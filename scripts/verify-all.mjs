import { attach } from "./cdp-attach.mjs";
import { writeFileSync } from "node:fs";

async function main() {
  const c = await attach(9222);
  console.log("Attached to Cubot CDP...");
  await c.sleep(1500);

  // If in library, open first book
  const inLibrary = await c.evaluate(`Boolean(document.querySelector("button[aria-label^=\\"Abrir \\"]"))`);
  if (inLibrary) {
    console.log("Opening book from library...");
    await c.evaluate(`document.querySelector("button[aria-label^=\\"Abrir \\"]")?.click()`);
    await c.sleep(3500);
  }

  const inReader = await c.evaluate(`Boolean(document.querySelector("foliate-view"))`);
  console.log("Reader active:", inReader);

  // 1. Select text in paragraph 1
  const selResult = await c.evaluate(`(() => {
    const fview = document.querySelector("foliate-view");
    if (!fview) return "no foliate-view";
    const contents = fview.renderer?.getContents();
    if (!contents || !contents[0]) return "no contents";
    const doc = contents[0].doc;
    const p = doc.querySelector("p");
    if (!p) return "no p";
    const range = doc.createRange();
    range.setStart(p.firstChild || p, 0);
    range.setEnd(p.firstChild || p, 15);
    const sel = doc.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    doc.dispatchEvent(new Event("selectionchange", { bubbles: true }));
    return sel.toString();
  })()`);
  console.log("Selected text:", selResult);

  // Wait for selection toolbar to render
  await c.sleep(800);

  // 2. Measure toolbar
  const tbData = await c.evaluate(`(() => {
    const tb = document.querySelector('[role="toolbar"][aria-label="Acciones sobre la selección"]');
    if (!tb) return { found: false };
    const parent = tb.parentElement;
    const rect = tb.getBoundingClientRect();
    const header = document.querySelector("header");
    const headerBottom = header ? header.getBoundingClientRect().bottom : 0;
    const palette = parent.querySelector('label[aria-label="Elegir color personalizado"]');
    const defaultBtns = Array.from(parent.querySelectorAll('button[aria-label^="Resaltar en "]'));
    return {
      found: true,
      top: rect.top,
      bottom: rect.bottom,
      left: rect.left,
      right: rect.right,
      headerBottom,
      isFullyVisibleBelowHeader: rect.top >= headerBottom,
      paletteFound: Boolean(palette),
      defaultColorButtonsCount: defaultBtns.length,
      defaultLabels: defaultBtns.map(b => b.getAttribute("aria-label")),
      parentClasses: parent.className
    };
  })()`);
  console.log("Toolbar assessment:", tbData);

  // Take screenshot of toolbar
  const shot1 = await c.send("Page.captureScreenshot", { format: "png" });
  writeFileSync("out/cubot-toolbar-verified.png", Buffer.from(shot1.data, "base64"));
  console.log("Saved out/cubot-toolbar-verified.png");

  // 3. Test Inspector Image Search
  console.log("Testing Inspector Image Search UI & Results...");
  // Open Inspector
  await c.evaluate(`document.querySelector('button[aria-label="Inspector"]')?.click()`);
  await c.sleep(1200);

  // If there are entities or we need an entity, let us check
  const inspectorCheck = await c.evaluate(`(() => {
    const title = Array.from(document.querySelectorAll('h4')).find(h => h.textContent.includes("Imagen (Google / Web)"));
    const googleBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes("Google"));
    const searchInput = document.querySelector('input[placeholder*="Buscar imágenes"]');
    const searchBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes("Buscar"));
    const linkBtn = document.querySelector('button[title*="Pegar URL"]');
    return {
      sectionTitleFound: Boolean(title),
      googleBtnFound: Boolean(googleBtn),
      searchInputFound: Boolean(searchInput),
      searchBtnFound: Boolean(searchBtn),
      linkBtnFound: Boolean(linkBtn),
      searchInputValue: searchInput ? searchInput.value : null
    };
  })()`);
  console.log("Inspector Image UI check:", inspectorCheck);

  if (inspectorCheck.searchBtnFound) {
    // Click Buscar to test the new image search
    await c.evaluate(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === "Buscar" && b.closest('section'));
      if (btn) btn.click();
    })()`);
    console.log("Clicked Buscar, waiting 3s for web & wikipedia images...");
    await c.sleep(3500);

    const candidates = await c.evaluate(`(() => {
      const images = Array.from(document.querySelectorAll('section img[alt]')).map(img => ({
        alt: img.getAttribute("alt"),
        src: img.getAttribute("src")?.slice(0, 80)
      }));
      return {
        imageCount: images.length,
        samples: images.slice(0, 4)
      };
    })()`);
    console.log("Candidates returned:", candidates);
  }

  const shot2 = await c.send("Page.captureScreenshot", { format: "png" });
  writeFileSync("out/cubot-inspector-images-verified.png", Buffer.from(shot2.data, "base64"));
  console.log("Saved out/cubot-inspector-images-verified.png");

  c.close();
}

main().catch(err => {
  console.error("Verification error:", err);
  process.exit(1);
});
