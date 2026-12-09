import { cloud } from "@/integrations/cloud/client";

/** Calls the server function that checks permissions and writes roles, settings and entries. */
export function api<T = any>(action: string, body: Record<string, unknown> = {}) {
  return cloud.functions.invoke<T>("api", { action, ...body });
}
