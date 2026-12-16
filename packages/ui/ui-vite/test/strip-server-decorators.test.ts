import { parseAst } from "vite";
import { describe, expect, it } from "vitest";
import type { SyntaxNode } from "../src/syntax/index.js";
import { stripServerDecorators } from "../src/services/strip-server-decorators.js";

const strip = (source: string, packages = ["@efkit/http", "@efkit/events"]) =>
  stripServerDecorators(
    source,
    parseAst(source, { lang: "ts" }) as unknown as SyntaxNode,
    (specifier) => packages.includes(specifier),
  );

describe("the browser's copy of a module", () => {
  it("loses the decorators of a server-only package and the imports only they used", () => {
    const code = strip(`import { Module } from "@efkit/core";
import { UseHttp, Get } from "@efkit/http";
import { files } from "virtual:efkit/assets";
import { Handler } from "./handler";

@Module()
@UseHttp({ handlers: [Handler] }, { static: files })
export class AppModule {
  @Get("/x") list() {}
}
`)!;
    expect(code).not.toContain("UseHttp");
    expect(code).not.toContain("@efkit/http");
    expect(code).not.toContain("Handler");
    expect(code).not.toContain("virtual:efkit/assets");
    expect(code).not.toContain("@Get");
    expect(code).toContain('import { Module } from "@efkit/core";');
    expect(code).toContain("@Module()");
    expect(code).toContain("export class AppModule");
  });

  it("keeps an import that something else still reads, and a namespace decorator is found", () => {
    const code = strip(`import * as http from "@efkit/http";
import { Handler } from "./handler";
@http.UseHttp({ handlers: [Handler] })
export class A { static used = Handler; }
`)!;
    expect(code).not.toContain("@efkit/http");
    expect(code).toContain('import { Handler } from "./handler";');
  });

  it("takes the packages the application adds, and leaves a file without them alone", () => {
    const source = `import { OnMessage } from "@efkit/messaging";\n@OnMessage("a") class A {}\n`;
    expect(strip(source)).toBeUndefined();
    expect(strip(source, ["@efkit/messaging"])).not.toContain("OnMessage");
  });
});
