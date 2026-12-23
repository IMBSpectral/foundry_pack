import { exchange, ExtError } from "@/lib/external-apps";

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "cache-control": "no-store" };

/** OpenID Connect token endpoint: the outside app's server trades the one-time code for tokens. */
export async function POST(req: Request) {
  const type = req.headers.get("content-type") ?? "";
  const form = type.includes("application/json") ? new URLSearchParams((await req.json().catch(() => ({}))) as Record<string, string>) : new URLSearchParams(await req.text());
  try {
    return Response.json(await exchange(form, req.headers.get("authorization")), { headers: CORS });
  } catch (e) {
    if (e instanceof ExtError) return Response.json({ error: e.message }, { status: e.status, headers: CORS });
    throw e;
  }
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: { ...CORS, "access-control-allow-methods": "POST, OPTIONS" } });
}
