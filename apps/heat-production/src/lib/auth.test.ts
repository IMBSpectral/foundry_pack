import { describe, expect, it } from "vitest";
import { allowed, type Perm } from "./auth";

const perms: Perm[] = [
  { id: "1", role: "supervisor", page: "entry", can_create: 1, can_read: 1, can_update: 0, can_delete: 0 },
  { id: "2", role: "admin", page: "users", can_create: 1, can_read: 1, can_update: 1, can_delete: 1 },
];
describe("allowed", () => {
  it("follows the matrix", () => {
    expect(allowed(perms, "supervisor", "entry", "create")).toBe(true);
    expect(allowed(perms, "supervisor", "entry", "delete")).toBe(false);
    expect(allowed(perms, "admin", "users", "delete")).toBe(true);
  });
  it("denies unknown role or page", () => {
    expect(allowed(perms, null, "entry", "read")).toBe(false);
    expect(allowed(perms, "manager", "entry", "read")).toBe(false);
    expect(allowed(perms, "admin", "nope", "read")).toBe(false);
  });
});
