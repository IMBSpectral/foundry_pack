import { aiScope } from "./ai-meter";
import { lockedReply } from "./licence";

/**
 * Route handler wrapper. Auth helpers throw a Response (401/403/404); Next
 * would turn that into a 500, so hand it back as the reply instead.
 */
export function route<A extends unknown[]>(fn: (...args: A) => Promise<Response> | Response) {
  return async (...args: A): Promise<Response> => {
    try {
      // An unpaid, locked server answers only sign-in, export and licence requests.
      const locked = await lockedReply(args[0]);
      if (locked) return locked;
      return await aiScope(() => fn(...args));
    } catch (e) {
      if (e instanceof Response) return e;
      throw e;
    }
  };
}
