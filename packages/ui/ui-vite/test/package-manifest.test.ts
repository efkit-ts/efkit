import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseAst } from "vite";
import { afterAll, describe, expect, it } from "vitest";
import type { SyntaxNode } from "../src/syntax/index.js";
import { packageOf } from "../src/lib/package-manifest.js";
import { decoratorSources } from "../src/services/decorator-sources.js";

const root = mkdtempSync(join(tmpdir(), "efkit-manifest-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const write = (path: string, content: string) => {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), content);
};
write(
  "lib/package.json",
  JSON.stringify({ name: "@acme/lib", efkit: { browser: "./client", pure: ["left"] } }),
);
write("lib/dist/index.js", "");
// A nested package.json without a name belongs to the package around it.
write("lib/dist/package.json", JSON.stringify({ type: "module" }));
write("plain/package.json", JSON.stringify({ name: "plain" }));
write("plain/src/a.js", "");

describe("what a package says to @efkit/vite", () => {
  it("is the efkit field of the nearest package.json that names a package", () => {
    expect(packageOf(join(root, "lib/dist/index.js"))).toEqual({
      name: "@acme/lib",
      efkit: { browser: "./client", pure: ["left"] },
    });
  });

  it("lists @Action as a handler decorator of @efkit/events and of @efkit/ui-platform", () => {
    for (const manifest of ["core/events", "ui/ui-platform"]) {
      expect(
        packageOf(fileURLToPath(new URL(`../../../${manifest}/package.json`, import.meta.url)))
          ?.efkit.handlers,
      ).toContain("Action");
    }
  });

  it("is empty for a package that says nothing", () => {
    expect(packageOf(join(root, "plain/src/a.js"))).toEqual({ name: "plain", efkit: {} });
  });
});

describe("the modules a file's decorators come from", () => {
  it("are listed once, and a name that is not a decorator is left out", () => {
    const source = `import { Module } from "@efkit/core";
import { UseHttp, Get } from "@efkit/http";
import { helper } from "./helper";
@Module()
@UseHttp({ handlers: [] })
class A { @Get("/") list() { return helper(); } }
@Module() class B {}
`;
    expect(
      decoratorSources(parseAst(source, { lang: "ts" }) as unknown as SyntaxNode).sort(),
    ).toEqual(["@efkit/core", "@efkit/http"]);
  });
});
