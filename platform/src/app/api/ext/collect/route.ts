import { collect } from "@/lib/external-apps";

const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type" };
const seen = new Map<string, { n: number; at: number }>();

/** Analytics from an outside app's pages (the /ext/analytics.js script). Public, keyed by the site key, rate-limited per address. */
export async function POST(req: Request) {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
  const t = seen.get(ip);
  const now = Date.now();
  if (t && now - t.at < 60_000 && t.n > 300) return new Response(null, { status: 429, headers: CORS });
  seen.set(ip, t && now - t.at < 60_000 ? { n: t.n + 1, at: t.at } : { n: 1, at: now });
  if (seen.size > 20_000) seen.clear();
  const text = await req.text();
  if (text.length > 32_000) return new Response(null, { status: 413, headers: CORS });
  try {
    await collect(JSON.parse(text), req.headers.get("user-agent"), req.headers.get("cf-ipcountry") ?? req.headers.get("x-country"));
  } catch {
    // bad input from a page: ignore
  }
  return new Response(null, { status: 204, headers: CORS });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}
