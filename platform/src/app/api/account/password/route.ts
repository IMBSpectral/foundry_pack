import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/workspace";
import { route } from "@/lib/route";
import { MIN_PASSWORD, setPassword } from "@/lib/password-login";
import { verifyPassword } from "@/lib/passwords";

/**
 * The signed-in person's own password, for Settings → Preferences.
 *   GET                       -> { hasPassword, setAt, minLength }
 *   POST { current?, next }   -> { ok: true, signedOutElsewhere }
 *
 * Someone who arrived by sign-in link or GitHub has no password yet and may
 * set one without proving an old one — holding this session already proves
 * who they are. Replacing an existing password needs the old one, so a
 * borrowed laptop cannot lock the owner out.
 *
 * Every other session is signed out afterwards: the usual reason to change a
 * password is that someone else may have had it, and leaving their session
 * alive would make the change pointless.
 */
async function currentToken() {
  const jar = await cookies();
  return jar.get("__Secure-authjs.session-token")?.value ?? jar.get("authjs.session-token")?.value ?? null;
}

async function GET_() {
  const user = await requireUser();
  const me = await db.user.findUniqueOrThrow({ where: { id: user.id }, select: { passwordHash: true, passwordSetAt: true } });
  return Response.json({
    hasPassword: !!me.passwordHash,
    setAt: me.passwordSetAt?.toISOString() ?? null,
    minLength: MIN_PASSWORD,
  });
}

async function POST_(req: Request) {
  const user = await requireUser();
  const body = (await req.json().catch(() => ({}))) as { current?: unknown; next?: unknown };
  const current = typeof body.current === "string" ? body.current : "";
  const next = typeof body.next === "string" ? body.next : "";

  const me = await db.user.findUniqueOrThrow({ where: { id: user.id }, select: { passwordHash: true } });
  if (me.passwordHash) {
    if (!current) return Response.json({ error: "Enter your current password." }, { status: 400 });
    if (!(await verifyPassword(current, me.passwordHash))) {
      return Response.json({ error: "That current password isn't right." }, { status: 400 });
    }
    if (current === next) return Response.json({ error: "That is the password you already have." }, { status: 400 });
  }

  const problem = await setPassword(user.id, next);
  if (problem) return Response.json({ error: problem }, { status: 400 });

  const keep = await currentToken();
  const { count } = await db.session.deleteMany({
    where: { userId: user.id, ...(keep ? { NOT: { sessionToken: keep } } : {}) },
  });
  return Response.json({ ok: true, signedOutElsewhere: count });
}

export const GET = route(GET_);
export const POST = route(POST_);
