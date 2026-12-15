import { parseAst } from "vite";
import { describe, expect, it } from "vitest";
import { actionExports } from "../src/lib/action-exports.js";
import { actionHash } from "../src/lib/action-hash.js";
import { actionStubs } from "../src/lib/action-stubs.js";

const read = (source: string) => actionExports(parseAst(source) as never);

describe("an action file", () => {
  it("is a server file when its first statement is the directive", () => {
    expect(read('"use server";\nexport function* a() {}').serverFile).toBe(true);
    expect(read('import "x";\n"use server";\nexport function a() {}').serverFile).toBe(false);
    expect(read("export function a() {}").serverFile).toBe(false);
  });

  it("exports the functions the browser must call", () => {
    const exports = read(`"use server";
export function a() {}
export function* b() {}
export async function c() {}
export const d = () => 1, e = function* () {};
function f() {}
export { f, f as g };`);
    expect(exports.names).toEqual(["a", "b", "c", "d", "e", "f", "g"]);
    expect(exports.unsupported).toEqual([]);
  });

  it("reports the exports a stub cannot stand for", () => {
    const exports = read(`"use server";
export default function () {}
export * from "./other";
export { x } from "./other";`);
    expect(exports.unsupported).toEqual(["export default", "export *", "export … from"]);
  });
});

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
