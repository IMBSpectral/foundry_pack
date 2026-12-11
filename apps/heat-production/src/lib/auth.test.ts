import { describe, expect, it } from "vitest";
import { allowed, allowedPage, type Perm } from "./auth";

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

describe("allowedPage", () => {
  const base: Perm[] = [
    { id: "1", role: "manager", page: "overview", can_create: 0, can_read: 1, can_update: 0, can_delete: 0 },
    { id: "2", role: "supervisor", page: "overview", can_create: 0, can_read: 1, can_update: 0, can_delete: 0 },
  ];
  it("lets Tonnage follow Overview on an install that has no Tonnage rows yet", () => {
    expect(allowedPage(base, "manager", "tonnage", "read")).toBe(true);
    expect(allowedPage(base, "admin", "tonnage", "read")).toBe(false);
  });
  it("uses the Tonnage row once it exists", () => {
    const set = [...base, { id: "3", role: "supervisor", page: "tonnage", can_create: 0, can_read: 0, can_update: 0, can_delete: 0 }];
    expect(allowedPage(set, "supervisor", "tonnage", "read")).toBe(false);
    expect(allowedPage(set, "manager", "tonnage", "read")).toBe(true);
  });
});
