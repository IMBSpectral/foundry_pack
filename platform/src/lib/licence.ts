/**
 * Licence state for the Foundry Suite.
 *
 * The Foundry Suite runs on its own and is not licensed or controlled from any other
 * server: it never contacts an outside control server, and it is never locked. Seats
 * can still be capped per server with IOTX_SEATS (see suite-access.ts).
 *
 * The shape is kept so the rest of the platform reads it the same way.
 */

export type LicenceState = {
  state: "none" | "active" | "due" | "grace" | "locked";
  client?: string;
  seats?: number;
  paidUntil?: string;
  /** When the suite closes (grace) or closed (locked). */
  lockAt?: string;
  daysLeft?: number;
  reason?: string;
};

/** Where this server stands: always "none" (no licence needed, no limits from a licence). */
export async function licenceState(): Promise<LicenceState> {
  return { state: "none" };
}

/** Seats from a licence: there is none, so the cap (if any) comes from IOTX_SEATS. */
export async function licenceSeats(): Promise<number | null> {
  return null;
}

/** The reply for a request a licence lock stops: never locked, so always let it through. */
export async function lockedReply(_req: unknown): Promise<Response | null> {
  return null;
}
