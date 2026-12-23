import { cookies } from "next/headers";
import { route } from "@/lib/route";
import { sessionTokenFrom } from "@/lib/session-cookie";
import { heldState, releaseIfFree, sendTakeoverCode, SessionHoldError, takeOver } from "@/lib/single-session";
import { recordLogin } from "@/lib/login-log";

/**
 * A sign-in held because the person is signed in elsewhere (lib/single-session.ts).
 *   GET                             -> { held, email, others: [{ device, lastSeenAt }] }
 *   POST { action: "continue" }     -> { ok }   once the other session has signed out
 *   POST { action: "send" }         -> { ok }   email a code
 *   POST { action: "verify", code } -> { ok }   the code ends the other sessions
 */
async function token() {
  const jar = await cookies();
  return sessionTokenFrom(jar.getAll().map((c) => `${c.name}=${c.value}`).join("; "));
}

async function GET_() {
  const t = await token();
  const st = t ? await heldState(t) : null;
  if (!st) return Response.json({ held: false });
  const [name, domain] = st.email.split("@");
  return Response.json({ held: true, email: `${name.slice(0, 2)}${"•".repeat(Math.max(1, name.length - 2))}@${domain}`, others: st.others });
}

async function POST_(req: Request) {
  const t = await token();
  if (!t) return Response.json({ error: "Sign in again." }, { status: 401 });
  const b = ((await req.json().catch(() => null)) ?? {}) as { action?: string; code?: string };
  try {
    if (b.action === "continue") {
      const st = await heldState(t);
      if (!(await releaseIfFree(t))) {
        return Response.json({ error: "You're still signed in there. Sign out on that device first, or use a code from your email." }, { status: 409 });
      }
      if (st) await recordLogin(st.userId, "after-signout-elsewhere");
      return Response.json({ ok: true });
    }
    if (b.action === "send") {
      await sendTakeoverCode(t);
      return Response.json({ ok: true });
    }
    if (b.action === "verify") {
      const st = await heldState(t);
      await takeOver(t, String(b.code ?? "").slice(0, 12));
      if (st) await recordLogin(st.userId, "took-over-by-email-code");
      return Response.json({ ok: true });
    }
    return Response.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    if (e instanceof SessionHoldError) return Response.json({ error: e.message }, { status: 400 });
    throw e;
  }
}

export const GET = route(GET_);
export const POST = route(POST_);
