import { Schema } from "effect";
import { Route as EffectRoute } from "effect/ui";
import { describe, expect, it } from "vitest";
import { isCurrent } from "../../src/services/is-current.js";

describe("isCurrent", () => {
  it("is current at an address and under it, and only at it with exact", () => {
    expect(isCurrent("/users", "/users")).toBe(true);
    expect(isCurrent("/users/2", "/users")).toBe(true);
    expect(isCurrent("/users/2", "/users", { exact: true })).toBe(false);
    expect(isCurrent("/users", "/users", { exact: true })).toBe(true);
    expect(isCurrent("/users-all", "/users")).toBe(false);
    expect(isCurrent("/anything", "/")).toBe(false);
    expect(isCurrent("/", "/", { exact: true })).toBe(true);
  });

  it("is current at a route wherever it matches, and only where the whole path does with exact", () => {
    const user = EffectRoute.make("/users/:id", { params: { id: Schema.String } });
    expect(isCurrent("/users/2", user)).toBe(true);
    expect(isCurrent("/users/2/posts", user)).toBe(true);
    expect(isCurrent("/users/2/posts", user, { exact: true })).toBe(false);
    expect(isCurrent("/users/2", user, { exact: true })).toBe(true);
  });
});
