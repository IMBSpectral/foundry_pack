import { discovery } from "@/lib/external-apps";

/** OpenID Connect discovery: outside apps point their "sign in with" library at this server. */
export async function GET() {
  return Response.json(await discovery(), { headers: { "access-control-allow-origin": "*", "cache-control": "public, max-age=3600" } });
}
