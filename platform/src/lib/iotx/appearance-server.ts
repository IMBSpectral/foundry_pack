import { db } from "../db";
import { cleanAppearance, DEFAULT_APPEARANCE, type Appearance } from "./appearance";
import { activePack } from "./pack-server";

/**
 * The default appearance. On a pack server (SUITE_PACK) the pack's accent replaces the suite's
 * indigo for anyone still on the default; a colour someone picked is kept.
 */
function packDefault(a: Appearance): Appearance {
  const look = activePack()?.look;
  if (!look || a.accent !== DEFAULT_APPEARANCE.accent || a.accentCustom) return a;
  return { ...a, accent: look.accent, accentCustom: look.accentCustom };
}

/** A person's saved appearance (defaults when they never changed it). */
export async function loadAppearance(userId: string): Promise<Appearance> {
  const u = await db.user.findUnique({ where: { id: userId }, select: { theme: true, accent: true, accentCustom: true, shellBg: true } });
  if (!u) return packDefault(DEFAULT_APPEARANCE);
  return packDefault(cleanAppearance({ theme: u.theme, accent: u.accent, accentCustom: u.accentCustom, shellBg: (u.shellBg as Appearance["shellBg"] | null) ?? { kind: "none" } } as Partial<Appearance>));
}
