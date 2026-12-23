import { chromium, type Browser } from "playwright-core";
import { ensureSandbox } from "./sandbox";

/**
 * Lets the agent look at the app it built: a screenshot of the running
 * preview at a given width, plus what went wrong on the page (console errors,
 * failed requests) and whether anything spills sideways. One headless
 * browser is shared and started on first use.
 */

const g = globalThis as unknown as { __forgeBrowser?: Promise<Browser> };

function browser() {
  g.__forgeBrowser ??= chromium.launch({ headless: true }).catch((e) => {
    g.__forgeBrowser = undefined;
    throw e;
  });
  return g.__forgeBrowser;
}

export type AppView = { image: string; title: string; errors: string[]; overflowsX: boolean; scrollWidth: number };

export class AppViewError extends Error {}

export async function viewApp(
  projectId: string,
  opts: { path?: string; width?: number; session?: { token: string; user: { id: string; email: string } } } = {},
): Promise<AppView> {
  const state = await ensureSandbox(projectId);
  if (state.status !== "ready") throw new AppViewError("The preview isn't running, so there's nothing to look at yet.");
  const width = Math.min(1920, Math.max(320, Math.round(opts.width ?? 1280)));
  const path = opts.path?.startsWith("/") ? opts.path : `/${opts.path ?? ""}`;
  const b = await browser();
  const context = await b.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
  // Open the app already signed in: the Cloud client reads its session from localStorage.
  if (opts.session) {
    await context.addInitScript((s) => {
      try {
        localStorage.setItem("forge-cloud-session", s);
      } catch {}
    }, JSON.stringify(opts.session));
  }
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 300));
  });
  page.on("pageerror", (e) => errors.push(`Uncaught: ${e.message.slice(0, 300)}`));
  page.on("requestfailed", (r) => errors.push(`Request failed: ${r.url().slice(0, 200)}`));
  try {
    await page.goto(`http://127.0.0.1:${state.port}${path}`, { waitUntil: "load", timeout: 30_000 });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    await page.waitForTimeout(600);
    const { title, scrollWidth } = await page.evaluate(() => ({ title: document.title, scrollWidth: document.documentElement.scrollWidth }));
    // Long pages are cut at three screens: enough to judge, cheap to send.
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    const shot = await page.screenshot({ type: "jpeg", quality: 70, clip: { x: 0, y: 0, width, height: Math.min(height, 2700) } });
    return { image: shot.toString("base64"), title, errors: [...new Set(errors)].slice(0, 10), overflowsX: scrollWidth > width + 1, scrollWidth };
  } finally {
    await context.close().catch(() => undefined);
  }
}

// ── Trying a flow: click, type, choose, save, check ──────────────────────

export type FlowStep = {
  action: "goto" | "click" | "fill" | "select" | "check" | "uncheck" | "press" | "wait" | "expect_text" | "expect_no_text";
  /** What to act on: the visible text of a button or link, a field's label or placeholder, or a CSS selector (prefix css=). */
  target?: string;
  /** Text to type, option to choose, key to press, path to open, or text to expect. */
  value?: string;
};
export type FlowResult = {
  ok: boolean;
  steps: { step: string; ok: boolean; error?: string }[];
  /** Saves and other writes the page sent to the backend, with their answers. */
  writes: string[];
  errors: string[];
  text: string;
  image: string;
  url: string;
};

const describeStep = (s: FlowStep) => `${s.action}${s.target ? ` "${s.target}"` : ""}${s.value !== undefined && s.action !== "goto" ? ` = "${s.value}"` : s.value ? ` ${s.value}` : ""}`;

/**
 * Open the preview and carry out steps like a person would, stopping at the first one that
 * fails. Reports each step, every write the page sent to the backend (so a save is seen to
 * succeed or fail), console errors, the page's visible text and a final screenshot.
 */
export async function runFlow(
  projectId: string,
  opts: { path?: string; width?: number; session?: { token: string; user: { id: string; email: string } }; steps: FlowStep[] },
): Promise<FlowResult> {
  const state = await ensureSandbox(projectId);
  if (state.status !== "ready") throw new AppViewError("The preview isn't running, so there's nothing to try yet.");
  return runFlowAt(`http://127.0.0.1:${state.port}`, opts);
}

/** runFlow against a page already being served at `origin`. */
export async function runFlowAt(
  origin: string,
  opts: { path?: string; width?: number; session?: { token: string; user: { id: string; email: string } }; steps: FlowStep[] },
): Promise<FlowResult> {
  const width = Math.min(1920, Math.max(320, Math.round(opts.width ?? 1280)));
  const b = await browser();
  const context = await b.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
  if (opts.session) {
    await context.addInitScript((s) => {
      try {
        localStorage.setItem("forge-cloud-session", s);
      } catch {}
    }, JSON.stringify(opts.session));
  }
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  // A confirm() or alert() would block the page; accept it and note it.
  const dialogs: string[] = [];
  page.on("dialog", (d) => {
    dialogs.push(`${d.type()}: ${d.message().slice(0, 160)}`);
    void d.accept().catch(() => undefined);
  });
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 300));
  });
  page.on("pageerror", (e) => errors.push(`Uncaught: ${e.message.slice(0, 300)}`));
  const writes: string[] = [];
  page.on("response", (r) => {
    const m = r.request().method();
    if (m === "GET" || m === "HEAD" || m === "OPTIONS") return;
    const u = new URL(r.url());
    writes.push(`${m} ${u.pathname.replace(/^\/cloud\/v1\/[^/]+/, "")}${u.search.slice(0, 80)} -> ${r.status()}`);
  });
  page.on("requestfailed", (r) => {
    if (r.method() !== "GET") writes.push(`${r.method()} ${new URL(r.url()).pathname} -> failed (${r.failure()?.errorText ?? "no answer"})`);
  });

  const find = async (target: string) => {
    if (target.startsWith("css=")) return page.locator(target.slice(4)).first();
    const tries = [
      page.getByRole("button", { name: target, exact: true }),
      page.getByRole("link", { name: target, exact: true }),
      page.getByLabel(target, { exact: true }),
      page.getByPlaceholder(target, { exact: true }),
      page.getByRole("button", { name: target }),
      page.getByRole("link", { name: target }),
      page.getByRole("checkbox", { name: target }),
      page.getByRole("option", { name: target }),
      page.getByLabel(target),
      page.getByPlaceholder(target),
      page.getByText(target, { exact: true }),
      page.getByText(target),
    ];
    for (const l of tries) {
      const first = l.first();
      if ((await first.count().catch(() => 0)) && (await first.isVisible().catch(() => false))) return first;
    }
    throw new Error(`nothing visible matches "${target}"`);
  };

  const steps: FlowResult["steps"] = [];
  let ok = true;
  try {
    await page.goto(`${origin}${opts.path?.startsWith("/") ? opts.path : `/${opts.path ?? ""}`}`, { waitUntil: "load", timeout: 30_000 });
    await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => undefined);
    for (const s of opts.steps.slice(0, 40)) {
      const label = describeStep(s);
      try {
        const t = s.target ?? "";
        const v = s.value ?? "";
        switch (s.action) {
          case "goto":
            await page.goto(`${origin}${v.startsWith("/") ? v : `/${v}`}`, { waitUntil: "load", timeout: 30_000 });
            break;
          case "click":
            await (await find(t)).click();
            break;
          case "fill":
            await (await find(t)).fill(v);
            break;
          case "select": {
            const el = await find(t);
            const tag = await el.evaluate((n) => n.tagName.toLowerCase()).catch(() => "");
            if (tag === "select") await el.selectOption({ label: v }).catch(() => el.selectOption(v));
            else {
              // A custom picker: open it, then choose the option by its text.
              await el.click();
              await (await find(v)).click();
            }
            break;
          }
          case "check":
            await (await find(t)).check();
            break;
          case "uncheck":
            await (await find(t)).uncheck();
            break;
          case "press":
            if (t) await (await find(t)).press(v || "Enter");
            else await page.keyboard.press(v || "Enter");
            break;
          case "wait":
            await page.waitForTimeout(Math.min(5000, Number(v) || 800));
            break;
          case "expect_text":
            await page.getByText(v || t).first().waitFor({ state: "visible", timeout: 6000 });
            break;
          case "expect_no_text":
            if (await page.getByText(v || t).first().isVisible().catch(() => false)) throw new Error(`"${v || t}" is on the page`);
            break;
        }
        // Let saves and re-renders settle before the next step.
        await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => undefined);
        steps.push({ step: label, ok: true });
      } catch (e) {
        ok = false;
        steps.push({ step: label, ok: false, error: (e instanceof Error ? e.message : String(e)).split("\n")[0].slice(0, 300) });
        break;
      }
    }
    await page.waitForTimeout(400);
    const text = (await page.evaluate(() => document.body.innerText).catch(() => "")).replace(/\n{3,}/g, "\n\n").slice(0, 3000);
    const height = await page.evaluate(() => document.documentElement.scrollHeight).catch(() => 900);
    const shot = await page.screenshot({ type: "jpeg", quality: 65, clip: { x: 0, y: 0, width, height: Math.min(height, 1800) } });
    return {
      ok: ok && !errors.some((e) => e.startsWith("Uncaught")),
      steps,
      writes: [...writes, ...dialogs.map((d) => `dialog ${d}`)].slice(0, 30),
      errors: [...new Set(errors)].slice(0, 10),
      text,
      image: shot.toString("base64"),
      url: page.url().replace(origin, ""),
    };
  } finally {
    await context.close().catch(() => undefined);
  }
}
