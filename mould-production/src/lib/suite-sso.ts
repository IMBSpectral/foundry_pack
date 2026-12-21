// Admin pass-through from the suite: the suite opens this app with #sso=<token> (short-lived, signed with
// SUITE_SSO_KEY). Trade it for a session before the app renders, so a suite admin never sees the login page.
// The token is removed from the address first so it isn't kept in history.
import { cloud } from "@/integrations/cloud/client";

export async function signInFromSuite(): Promise<void> {
  const m = location.hash.match(/[#&]sso=([^&]+)/);
  if (!m) return;
  history.replaceState(null, "", location.pathname + location.search);
  try {
    const s = await cloud.functions.invoke<{ token: string; user: { id: string; email: string } }>("api", { action: "auth.sso", token: decodeURIComponent(m[1]) });
    if (s?.token) localStorage.setItem("forge-cloud-session-mould-production", JSON.stringify(s));
  } catch (e) {
    // Fall back to the normal login page.
    console.warn("Suite sign-in failed:", (e as Error).message);
  }
}
