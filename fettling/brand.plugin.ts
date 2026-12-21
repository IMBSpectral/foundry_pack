// Per-client branding. Everything a client sees by name (company, app name, colours, icon)
// comes from brand.config.json next to this file, so one codebase serves any client.
// The plugin: exposes the config to the app as __BRAND__, fills %BRAND.<key>% in index.html,
// and serves / emits manifest.webmanifest built from the same config.
import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

export interface Brand {
  company: string;      // the client's company name, e.g. "Acme Castings"
  appName: string;      // full app name, e.g. "Mould Production"
  shortName: string;    // name under the home-screen icon
  description: string;
  themeColor: string;   // browser toolbar colour
  backgroundColor: string;
  icon: string;         // path under public/, e.g. "/icon.svg"
}

export function loadBrand(root = __dirname): Brand {
  const file = path.resolve(root, "brand.config.json");
  return JSON.parse(fs.readFileSync(file, "utf8")) as Brand;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

export function brandPlugin(brand: Brand): Plugin {
  const title = brand.company ? `${brand.appName} · ${brand.company}` : brand.appName;
  const type = brand.icon.endsWith(".svg") ? "image/svg+xml" : "image/png";
  let manifest: string;
  const makeManifest = (base: string) => JSON.stringify({
    name: title,
    short_name: brand.shortName,
    description: brand.description,
    start_url: base,
    scope: base,
    display: "standalone",
    background_color: brand.backgroundColor,
    theme_color: brand.themeColor,
    icons: [
      { src: /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(brand.icon) ? brand.icon : base + brand.icon.replace(/^\/+/, ""), sizes: "any", type, purpose: "any" },
      { src: /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(brand.icon) ? brand.icon : base + brand.icon.replace(/^\/+/, ""), sizes: "any", type, purpose: "maskable" },
    ],
  }, null, 2);
  const values: Record<string, string> = { ...brand, title, iconType: type } as Record<string, string>;
  return {
    name: "brand",
    configResolved(config) { manifest = makeManifest(config.base); },
    config: () => ({ define: { __BRAND__: JSON.stringify({ ...brand, title }) } }),
    // "pre": fill the placeholders before Vite parses the links in index.html.
    transformIndexHtml: { order: "pre", handler: (html) => html.replace(/%BRAND\.(\w+)%/g, (_, k: string) => esc(values[k] ?? "")) },
    configureServer(server) {
      server.middlewares.use("/manifest.webmanifest", (_req, res) => {
        res.setHeader("content-type", "application/manifest+json");
        res.end(manifest);
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "manifest.webmanifest", source: manifest });
    },
  };
}
