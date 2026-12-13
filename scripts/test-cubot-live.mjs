import { attach } from "./cdp-attach.mjs";
import { writeFileSync } from "node:fs";

async function main() {
  const c = await attach(9222);
  console.log("Attached to Cubot CDP...");

  // Select text in first paragraph
  const selectRes = await c.evaluate(`(() => {
    const fview = document.querySelector("foliate-view");
    if (!fview) return { error: "no fview" };
    const contents = fview.renderer?.getContents();
    if (!contents || !contents[0]) return { error: "no contents" };
    const doc = contents[0].doc;
    const p = doc.querySelector("p");
    if (!p) return { error: "no p" };
    
    const range = doc.createRange();
    range.setStart(p.firstChild || p, 0);
    range.setEnd(p.firstChild || p, 10);
    const sel = doc.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    doc.dispatchEvent(new Event("selectionchange", { bubbles: true }));
    return { ok: true, text: sel.toString() };
  })()`);
  console.log("Selection dispatched:", selectRes);

  // Wait 400ms for selectionTimer (150ms) + render
  await c.sleep(500);

  // Measure SelectionToolbar
  const tbMetrics = await c.evaluate(`(() => {
    const tb = document.querySelector('[role="toolbar"][aria-label="Acciones sobre la selección"]');
    if (!tb) return { found: false };
    const parent = tb.parentElement;
    const rect = tb.getBoundingClientRect();
    const header = document.querySelector("header");
    const headerBottom = header ? header.getBoundingClientRect().bottom : 0;
    const palette = parent.querySelector('label[aria-label="Elegir color personalizado"]');
    const defaultButtons = Array.from(parent.querySelectorAll('button[aria-label^="Resaltar en "]'));
    return {
      found: true,
      rect: { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width },
      headerBottom,
      isFullyVisibleBelowHeader: rect.top >= headerBottom,
      palettePresent: Boolean(palette),
      defaultColorButtonsCount: defaultButtons.length,
      defaultLabels: defaultButtons.map(b => b.getAttribute("aria-label")),
      parentClasses: parent.className
    };
  })()`);
  console.log("Selection Toolbar status on Cubot:", JSON.stringify(tbMetrics, null, 2));

  // Take screenshot of reader with selection toolbar
  const shot1 = await c.send("Page.captureScreenshot", { format: "png" });
  writeFileSync("out/cubot-selection-toolbar-live.png", Buffer.from(shot1.data, "base64"));
  console.log("Captured: out/cubot-selection-toolbar-live.png");

  // Open Inspector
  console.log("Opening Inspector...");
  await c.evaluate(`(() => {
    const btn = document.querySelector('button[aria-label^="Inspector de entidades"]');
    if (btn) btn.click();
  })()`);
  await c.sleep(1000);

  // In inspector, create/open an entity to test image search
  const createEntity = await c.evaluate(`(() => {
    // Click button to add entity if empty, or click first entity
    const firstEntity = document.querySelector('aside button[title*="Ver ficha"]');
    if (firstEntity) {
      firstEntity.click();
      return "opened existing entity";
    }
    const addBtn = Array.from(document.querySelectorAll('aside button')).find(b => b.textContent.includes("Nueva entidad"));
    if (addBtn) {
      addBtn.click();
      return "created new entity";
    }
    return "none";
  })()`);
  console.log("Entity action:", createEntity);
  await c.sleep(1000);

  // Check Inspector image search UI
  const imageUi = await c.evaluate(`(() => {
    const title = Array.from(document.querySelectorAll('h4')).find(h => h.textContent.includes("Imagen (Google / Web)"));
    const googleBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes("Google"));
    const searchInput = document.querySelector('input[placeholder*="Buscar imágenes"]');
    const searchBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === "Buscar" && b.closest('section'));
    const linkBtn = document.querySelector('button[title*="Pegar URL"]');
    return {
      sectionTitleFound: Boolean(title),
      googleBtnFound: Boolean(googleBtn),
      searchInputFound: Boolean(searchInput),
      searchBtnFound: Boolean(searchBtn),
      linkBtnFound: Boolean(linkBtn),
      currentSearchValue: searchInput?.value || null
    };
  })()`);
  console.log("Image Search UI on Cubot:", JSON.stringify(imageUi, null, 2));

  // Perform search
  if (imageUi.searchBtnFound) {
    console.log("Clicking Buscar image button...");
    await c.evaluate(`(() => {
      const inp = document.querySelector('input[placeholder*="Buscar imágenes"]');
      if (inp) {
        inp.value = "Arthur Schopenhauer";
        inp.dispatchEvent(new Event("input", { bubbles: true }));
      }
      const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === "Buscar" && b.closest('section'));
      if (btn) btn.click();
    })()`);
    await c.sleep(3500);

    const candidates = await c.evaluate(`(() => {
      const imgs = Array.from(document.querySelectorAll('section img[alt]')).map(img => ({
        alt: img.getAttribute("alt"),
        src: img.getAttribute("src")?.slice(0, 90)
      }));
      return {
        count: imgs.length,
        items: imgs.slice(0, 4)
      };
    })()`);
    console.log("Candidate results on Cubot:", JSON.stringify(candidates, null, 2));
  }

  const shot2 = await c.send("Page.captureScreenshot", { format: "png" });
  writeFileSync("out/cubot-inspector-images-live.png", Buffer.from(shot2.data, "base64"));
  console.log("Captured: out/cubot-inspector-images-live.png");

  c.close();
}

main().catch(err => {
  console.error("Test error:", err);
  process.exit(1);
});
