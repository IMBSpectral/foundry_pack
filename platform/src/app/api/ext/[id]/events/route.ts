import { ExtError, receiveEvent } from "@/lib/external-apps";
import { route } from "@/lib/route";

type Ctx = { params: Promise<{ id: string }> };

/**
 * An outside app tells the suite something happened:
 *   POST /api/ext/<app id>/events   Authorization: Bearer <app key>
 *   { "type": "order.created", "title": "Order #123 from Acme", "data": { ... } }
 */
async function POST_(req: Request, { params }: Ctx) {
  const { id } = await params;
  const key = req.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1] ?? req.headers.get("x-iotx-key");
  try {
    return Response.json(await receiveEvent(id, key, await req.json().catch(() => null)), { status: 201 });
  } catch (e) {
    if (e instanceof ExtError) return Response.json({ error: e.message }, { status: e.status });
    throw e;
  }
}

export const POST = route(POST_);
