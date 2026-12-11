// Part data for the Tonnage page, read on the server so the other modules' read keys stay here:
//   Product & Engineering (02) `parts`: casting weight (gross, or net when no gross) and grade (material code)
//   Pattern & Tooling (03) `patterns`: cavities per part, and which parts are made together in one mould
// Each link is optional (PRODUCT_* and PATTERN_* secrets, see functions/_shared/links.ts). Signed-in users only.
import { readMasters } from "./_shared/links.ts";

const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json" } });

export default async function (_req: Request, ctx: { user: { id: string; email: string } | null }) {
  if (!ctx?.user) return json({ error: "Sign in first" }, 401);
  try {
    return json(await readMasters());
  } catch (e: any) {
    return json({ error: e?.message ?? "Could not read the part data." }, 502);
  }
}
