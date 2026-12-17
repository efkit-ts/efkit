import { parseAst } from "vite";
import { describe, expect, it } from "vitest";
import type { SyntaxNode } from "../src/syntax/index.js";
import { stripServerDecorators } from "../src/services/strip-server-decorators.js";

const strip = (source: string, packages = ["@efkit/http", "@efkit/events"]) =>
  stripServerDecorators(
    source,
    parseAst(source, { lang: "ts" }) as unknown as SyntaxNode,
    (specifier) => packages.includes(specifier),
    (specifier, name) =>
      ["@efkit/ui-platform", "@efkit/events"].includes(specifier) &&
      ["Page", "Action"].includes(name),
    (specifier, name) => specifier === "@efkit/core" && name === "UseLayer",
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

  it("loses the handle() of a page or an action, and the imports only it used", () => {
    const code = strip(`import { serviceKey } from "@efkit/core";
import { Page as Screen, Action, Layout } from "@efkit/ui-platform";
import { UsersService } from "../users.service";
import { Users } from "../users.tsrx";
import { Find } from "./find";

@Screen(Users, "/users")
export class UsersPage {
  static handle() {}
  *handle() {
    const users = yield* serviceKey(UsersService);
    return users.all();
  }
  other() {}
}

@Action(Find)
export class FindAction {
  @Get("/x")
  *handle() {
    return UsersService;
  }
}

@Layout(Users, "/")
export class Shell {
  handle() {
    return 1;
  }
}
`)!;
    expect(code).not.toContain("UsersService");
    expect(code).not.toContain("serviceKey");
    expect(code).not.toContain("@Get");
    expect(code).not.toContain("users.all");
    expect(code).toContain('import { Page as Screen, Action, Layout } from "@efkit/ui-platform";');
    expect(code).toContain('import { Users } from "../users.tsrx";');
    expect(code).toContain("other() {}");
    expect(code).toContain("static handle() {}");
    // A layout is not one of the decorators this module's handlers name here.
    expect(code).toContain("handle() {\n    return 1;");
  });

  it("loses an @Action imported from the server package @efkit/events, with its handle()", () => {
    const code = strip(`import { serviceKey } from "@efkit/core";
import { Action } from "@efkit/events";
import { UsersService } from "../users.service";
import { Find } from "./find";

@Action(Find)
export class FindAction {
  *handle() {
    return yield* serviceKey(UsersService);
  }
}
`)!;
    expect(code).not.toContain("@efkit/events");
    expect(code).not.toContain("@Action");
    expect(code).not.toContain("UsersService");
    expect(code).not.toContain("serviceKey");
    expect(code).toContain("export class FindAction");
  });

  it("leaves a handle() alone when the decorator is not the handlers' module's", () => {
    expect(
      strip(`import { Page } from "./mine";\n@Page() class A { handle() {} }\n`),
    ).toBeUndefined();
  });

  it("loses the providers a module lists with a decorator its package declares server-only", () => {
    const code = strip(`import { Module, UseLayer as Provide } from "@efkit/core";
import { UsersService } from "./users.service";
import { format } from "./format";

@Module()
@Provide(UsersService)
export class UsersModule {
  label() {
    return format("users");
  }
}
`)!;
    expect(code).not.toContain("Provide");
    expect(code).not.toContain("UsersService");
    expect(code).toContain('import { Module } from "@efkit/core";');
    expect(code).toContain('import { format } from "./format";');
  });
});
