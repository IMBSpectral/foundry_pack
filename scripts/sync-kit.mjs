// Copies the shared module kit into every module that uses it (pack.json: "kit": true).
//   kit/functions/_kit/*  ->  apps/<slug>/functions/_kit/
//   kit/web/*             ->  apps/<slug>/src/kit/
// Each module keeps its own copy so it builds and deploys on its own.
//   node scripts/sync-kit.mjs           copy
//   node scripts/sync-kit.mjs --check   fail if any copy differs from kit/ (use before a release)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");
const pack = JSON.parse(fs.readFileSync(path.join(root, "pack.json"), "utf8"));
const apps = pack.apps.filter((a) => a.kit).map((a) => a.slug);
const HEADER = (src) => `// GENERATED from ${src} by scripts/sync-kit.mjs. Edit kit/, not this copy.\n`;

const pairs = [
  ["kit/functions/_kit", "functions/_kit"],
  ["kit/web", "src/kit"],
];

let drift = 0;
for (const slug of apps) {
  const appDir = path.join(root, "apps", slug);
  if (!fs.existsSync(appDir)) {
    console.error(`missing app folder: apps/${slug}`);
    drift++;
    continue;
  }
  for (const [from, to] of pairs) {
    const src = path.join(root, from);
    const dst = path.join(appDir, to);
    const want = new Map();
    for (const f of fs.readdirSync(src)) {
      const body = fs.readFileSync(path.join(src, f), "utf8");
      const head = f.endsWith(".sql") ? HEADER(`${from}/${f}`).replace(/^\/\//, "--") : HEADER(`${from}/${f}`);
      want.set(f, head + body);
    }
    const have = fs.existsSync(dst) ? fs.readdirSync(dst) : [];
    for (const [f, body] of want) {
      const p = path.join(dst, f);
      const cur = fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null;
      if (cur === body) continue;
      if (check) {
        console.error(`out of date: apps/${slug}/${to}/${f}`);
        drift++;
      } else {
        fs.mkdirSync(dst, { recursive: true });
        fs.writeFileSync(p, body);
        console.log(`wrote apps/${slug}/${to}/${f}`);
      }
    }
    for (const f of have.filter((f) => !want.has(f))) {
      if (check) {
        console.error(`not in kit: apps/${slug}/${to}/${f}`);
        drift++;
      } else {
        fs.rmSync(path.join(dst, f));
        console.log(`removed apps/${slug}/${to}/${f}`);
      }
    }
  }
}
if (check && drift) {
  console.error(`${drift} kit file(s) out of date. Run: node scripts/sync-kit.mjs`);
  process.exit(1);
}
console.log(check ? "kit copies are up to date" : `kit synced into ${apps.length} module(s)`);
