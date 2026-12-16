import { describe, expect, it } from "vitest";
import { actionHash } from "../../src/vite/action-hash.js";
import { actionStubs } from "../../src/vite/action-stubs.js";

describe("an action stub", () => {
  it("hashes a function as Ripple's runtime does", () => {
    // sha256("/src/bump.action.ts#bump"), first eight hex digits
    expect(actionHash("/src/bump.action.ts", "bump")).toBe("dd71c50a");
  });

  it("calls the function's route as an Effect and carries no server code", () => {
    const stub = actionStubs("/src/bump.action.ts", ["bump", "stats"]);
    expect(stub).toContain(`rpc("dd71c50a", args`);
    expect(stub).toContain(`export const stats = `);
    expect(stub).toContain("Effect.tryPromise");
    expect(stub).not.toContain("serviceKey");
  });
});
