import { ExtError, userinfo } from "@/lib/external-apps";

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization", "cache-control": "no-store" };

/** OpenID Connect userinfo: who the access token belongs to. */
async function handle(req: Request) {
  try {
    return Response.json(await userinfo(req.headers.get("authorization")), { headers: CORS });
  } catch (e) {
    if (e instanceof ExtError) return Response.json({ error: e.message }, { status: e.status, headers: { ...CORS, "www-authenticate": 'Bearer error="invalid_token"' } });
    throw e;
  }
}
export const GET = handle;
export const POST = handle;
export function OPTIONS() {
  return new Response(null, { status: 204, headers: { ...CORS, "access-control-allow-methods": "GET, POST, OPTIONS" } });
}
