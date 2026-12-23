import { oidcKeys } from "@/lib/external-apps";

/** The public key outside apps check ID tokens with. */
export async function GET() {
  const k = await oidcKeys();
  return Response.json({ keys: [k.publicJwk] }, { headers: { "access-control-allow-origin": "*", "cache-control": "public, max-age=3600" } });
}
