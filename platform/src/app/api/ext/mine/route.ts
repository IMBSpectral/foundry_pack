import { appsFor } from "@/lib/external-apps";
import { route } from "@/lib/route";
import { currentWorkspace, requireUser } from "@/lib/workspace";

/** The outside apps this person may open (the sidebar's "Company apps"). */
async function GET_() {
  const user = await requireUser();
  const ws = await currentWorkspace(user.id);
  return Response.json({ apps: await appsFor(user.id, ws.id) });
}

export const GET = route(GET_);
