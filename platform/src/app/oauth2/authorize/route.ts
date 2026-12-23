import { auth } from "@/lib/auth";
import { checkAuthorize, issueCode, mayUse } from "@/lib/external-apps";
import { licenceState } from "@/lib/licence";
import { getBrand } from "@/lib/brand";

/**
 * OpenID Connect sign-in for outside apps. Signed out: off to the suite's
 * sign-in, then back here. Signed in and allowed: straight back to the app
 * with a one-time code (company apps need no extra "allow" click).
 */
function page(title: string, text: string, status = 403) {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return new Response(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>` +
      `<body style="font:15px/1.5 system-ui,sans-serif;background:#f4f4f5;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px">` +
      `<main style="max-width:420px;background:#fff;border:1px solid #e4e4e7;border-radius:16px;padding:28px"><h1 style="font-size:20px;margin:0 0 8px">${esc(title)}</h1><p style="margin:0;color:#52525b">${esc(text)}</p>` +
      `<p style="margin:16px 0 0"><a href="/home">Go to the suite</a></p></main>`,
    { status, headers: { "content-type": "text/html; charset=utf-8" } },
  );
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const q = url.searchParams;
  const brand = getBrand().name;
  const checked = await checkAuthorize(q);
  if (!checked.app) return page("Can't sign in", checked.error, 400);
  const back = (params: Record<string, string>) => {
    const r = new URL(checked.redirectUri!);
    for (const [k, v] of Object.entries(params)) r.searchParams.set(k, v);
    if (q.get("state")) r.searchParams.set("state", q.get("state")!);
    return Response.redirect(r.toString(), 302);
  };
  if ("error" in checked && checked.error) return back({ error: "unsupported_response_type", error_description: checked.error });

  const session = (await auth()) as unknown as { user?: { id: string } } | null;
  if (!session?.user?.id) {
    const here = `${url.pathname}${url.search}`;
    return Response.redirect(new URL(`/login?redirect=${encodeURIComponent(here)}`, process.env.AUTH_URL ?? url.origin).toString(), 302);
  }
  if ((await licenceState()).state === "locked") return page(`${brand} is closed`, "The subscription has ended, so apps can't sign in with it until it's renewed.");
  if (!(await mayUse(checked.app, session.user.id))) {
    return page(`No access to ${checked.app.name}`, `Your ${brand} account doesn't have access to ${checked.app.name}. Ask an admin to give you access in Settings → Outside apps.`);
  }
  return back({ code: await issueCode(checked.app, session.user.id, q) });
}
