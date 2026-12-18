import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
// @ts-expect-error type error without @types/node package
import process from "node:process";
const host = process.env.TAURI_DEV_HOST;

const PROJECT_ROOT = fileURLToPath(new URL(".", import.meta.url));

// Los libros de prueba (ediciones con copyright de la carpeta del usuario)
// se sirven SOLO en local desde Pruebas_libros/, nunca se copian a public/
// ni entran en dist/: la vista previa puede leerlos sin redistribuirlos.
const PRUEBAS_MAP: Record<string, string> = {
  "schopenhauer.epub": "Parerga y paralipomena I - Arthur Schopenhauer.epub",
  "hessen.epub": "Teoria del conocimiento - Johannes Hessen.epub",
};

function pruebasLibros(): Plugin {
  const middleware = (
    req: { url?: string },
    res: {
      statusCode: number;
      setHeader: (name: string, value: string) => void;
      end: (body?: Buffer | string) => void;
    },
    next: () => void,
  ) => {
    const key = (req.url ?? "").split("?")[0].replace(/^\/+/, "");
    const fileName = PRUEBAS_MAP[key];
    if (!fileName) return next();
    try {
      const body = readFileSync(join(PROJECT_ROOT, "Pruebas_libros", fileName));
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/epub+zip");
      res.setHeader("Cache-Control", "no-store");
      res.end(body);
    } catch {
      res.statusCode = 404;
      res.end("Libro de prueba no disponible en este equipo.");
    }
  };
  return {
    name: "minerva-pruebas-libros",
    configureServer(server) {
      server.middlewares.use("/pruebas", middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use("/pruebas", middleware);
    },
  };
}

function webImagesPlugin(): Plugin {
  return {
    name: "minerva-web-images",
    configureServer(server) {
      server.middlewares.use("/api/web-images", async (req, res) => {
        try {
          const urlObj = new URL(req.url ?? "", "http://localhost:1420");
          const q = urlObj.searchParams.get("q") ?? "";
          if (!q.trim()) {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json");
            res.end("[]");
            return;
          }
          const bingUrl = `https://www.bing.com/images/search?q=${encodeURIComponent(q.trim())}&form=HDRSC2`;
          const resp = await fetch(bingUrl, {
            headers: {
              "User-Agent":
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
              "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
            },
          });
          const html = await resp.text();
          const murls = [...html.matchAll(/murl&quot;:&quot;(https?:\/\/[^&]+?)&quot;/g)].map((m) => m[1]);
          const turls = [...html.matchAll(/turl&quot;:&quot;(https?:\/\/[^&]+?)&quot;/g)].map((m) => m[1]);
          const titles = [...html.matchAll(/t1&quot;:&quot;([^&]+?)&quot;/g)].map((m) => m[1]);
          const results = [];
          for (let i = 0; i < Math.min(28, murls.length); i++) {
            results.push({
              url: murls[i],
              thumbUrl: turls[i] || murls[i],
              title: titles[i] || q,
              author: "Web",
              license: "Web",
              sourceUrl: murls[i],
            });
          }
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(results));
        } catch {
          res.statusCode = 500;
          res.setHeader("Content-Type", "application/json");
          res.end("[]");
        }
      });
    },
  };
}

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [react(), tailwindcss(), pruebasLibros(), webImagesPlugin()],

  // Foliate-js vendorizado en third_party/ con dos guards de carga (ver
  // MINERVA_PRD.md §4.4): el paquete npm publicado no los incluye.
  resolve: {
    alias: {
      "foliate-js": fileURLToPath(new URL("./third_party/foliate-js", import.meta.url)),
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. Vite should ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
