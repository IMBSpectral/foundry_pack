import { requireUser, requireProject } from "@/lib/workspace";
import { route } from "@/lib/route";
import { listArtifacts, readVisual } from "@/lib/visuals";

type Ctx = { params: Promise<{ id: string }> };

/** The project's artifacts (visual explanations and documents); ?id= returns one document's Markdown. */
async function GET_(req: Request, { params }: Ctx) {
  const { id } = await params;
  const user = await requireUser();
  await requireProject(user.id, id, "view");
  const one = new URL(req.url).searchParams.get("id");
  if (one) {
    const found = await readVisual(id, one);
    if (!found) return Response.json({ error: "Not found" }, { status: 404 });
    // ?download=1: the artifact as a file (documents as Markdown, visuals as SVG or HTML).
    if (new URL(req.url).searchParams.get("download")) {
      const { visual: v, body } = found;
      const ext = v.kind === "doc" ? "md" : v.kind;
      const type = v.kind === "doc" ? "text/markdown" : v.kind === "svg" ? "image/svg+xml" : "text/html";
      const name = (v.title.replace(/[\\/:*?"<>|\r\n]+/g, " ").replace(/\s+/g, " ").trim() || "artifact").slice(0, 100);
      return new Response(body, {
        headers: {
          "content-type": `${type}; charset=utf-8`,
          "content-disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_")}.${ext}"; filename*=UTF-8''${encodeURIComponent(name)}.${ext}`,
          "x-content-type-options": "nosniff",
        },
      });
    }
    return Response.json({ artifact: found.visual, markdown: found.visual.kind === "doc" ? found.body : null });
  }
  return Response.json({ artifacts: await listArtifacts(id) });
}

export const GET = route(GET_);
