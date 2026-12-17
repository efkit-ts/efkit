import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseAst } from "vite";
import { afterAll, describe, expect, it } from "vitest";
import type { SyntaxNode } from "../src/syntax/index.js";
import { globRegExp } from "../src/lib/glob-regexp.js";
import { joinPath } from "../src/lib/join-path.js";
import { pageRoutes } from "../src/services/page-routes.js";
import { projectPages } from "../src/services/project-pages.js";
import { routeTypes } from "../src/services/route-types.js";

const routesOf = (source: string) =>
  pageRoutes(source, parseAst(source, { lang: "ts" }) as unknown as SyntaxNode);

describe("the routes a page declares", () => {
  it("are its path, the path of its options, or the Route it names and imports", () => {
    const source = `import { Page } from "@efkit/ui-platform";
import { DashboardRoute } from "../routes/dashboard.routes.js";
import * as people from "../routes/people.js";
@Page(Home, "/")
export class HomePage {}
@Page(Users, { path: "/users/:id?", slots: [] })
export class UsersPage {}
@Page(Dashboard, DashboardRoute.routes.Dashboard)
export class DashboardPage {}
@Page(Person, people.PeopleRoute.routes.Person)
export class PersonPage {}
const Local = {};
@Page(Other, Local)
export class OtherPage {}`;
    expect(routesOf(source)).toEqual([
      { path: "/" },
      { path: "/users/:id?" },
      {
        expression: "DashboardRoute.routes.Dashboard",
        root: "DashboardRoute",
        from: { specifier: "../routes/dashboard.routes.js", imported: "DashboardRoute" },
      },
      {
        expression: "people.PeopleRoute.routes.Person",
        root: "people",
        from: { specifier: "../routes/people.js", imported: "*" },
      },
    ]);
  });

  it("ignore a Page that is not Efkit's", () => {
    expect(routesOf(`import { Page } from "./mine"; @Page(A, "/x") export class X {}`)).toEqual([]);
  });
});

describe("the generated route types", () => {
  const out = "/app/src/routes.gen.ts";
  const pages = [
    {
      file: "/app/src/modules/dashboard/pages/dashboard.pages.ts",
      routes: [
        { path: "/" },
        {
          expression: "DashboardRoute.routes.Dashboard",
          root: "DashboardRoute",
          from: { specifier: "../routes/dashboard.routes.js", imported: "DashboardRoute" },
        },
        {
          expression: "DashboardRoute.routes.Dashboard",
          root: "DashboardRoute",
          from: { specifier: "../routes/dashboard.routes.js", imported: "DashboardRoute" },
        },
      ],
    },
    { file: "/app/src/modules/users/pages/users.pages.ts", routes: [{ path: "/users/:id" }] },
  ];

  it("register each route once, importing a Route from where its page does", () => {
    const code = routeTypes(pages, out, "@efkit/ui-platform-ripple/router");
    expect(code).toContain(
      'import type { DashboardRoute as route0 } from "./modules/dashboard/routes/dashboard.routes.js";',
    );
    expect(code).toContain('declare module "@efkit/ui-platform-ripple/router"');
    // TypeScript resolves an augmentation's module only when the program imports it.
    expect(code).toContain(
      'import type { Register as RouteRegister } from "@efkit/ui-platform-ripple/router";',
    );
    expect(code).toContain('declare module "@efkit/ui-platform/router"');
    expect(code).toContain("typeof route0.routes.Dashboard,");
    expect(code).toContain('"/users/:id",');
    expect(code.match(/typeof route0/g)).toHaveLength(1);
    expect(code.trimEnd().endsWith("export {};")).toBe(true);
  });

  it("is a module even when no page names a Route, and keeps a package specifier", () => {
    expect(routeTypes([], out, "m")).toContain("export {};");
    const code = routeTypes(
      [
        {
          file: "/app/src/a.ts",
          routes: [
            { expression: "R.a", root: "R", from: { specifier: "@acme/routes", imported: "R" } },
          ],
        },
      ],
      out,
      "m",
    );
    expect(code).toContain('from "@acme/routes";');
  });
});

describe("globs over project paths", () => {
  it("match a folder, any folder, one of several and one character", () => {
    const glob = globRegExp("/src/modules/*/{pages,layouts}/*.ts");
    expect(glob.test("/src/modules/users/pages/users.pages.ts")).toBe(true);
    expect(glob.test("/src/modules/users/layouts/a.ts")).toBe(true);
    expect(glob.test("/src/modules/users/services/a.ts")).toBe(false);
    expect(glob.test("/src/modules/users/pages/deep/a.ts")).toBe(false);
    expect(globRegExp("/src/**/*.pages.ts").test("/src/a/b/c.pages.ts")).toBe(true);
    expect(globRegExp("/src/**/*.pages.ts").test("/src/c.pages.ts")).toBe(true);
    expect(globRegExp("/src/?.ts").test("/src/a.ts")).toBe(true);
    expect(globRegExp("/src/?.ts").test("/src/ab.ts")).toBe(false);
  });
});

describe("the pages of every @UseUi", () => {
  const root = mkdtempSync(join(tmpdir(), "efkit-ui-pages-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const files: Record<string, string> = {
    "src/modules/users/users.module.ts": `import { UseUi } from "@efkit/ui-platform";
@UseUi("/users", { routes: "./pages/*.ts" })
export class UsersModule {}`,
    "src/modules/users/pages/user.ts": `import { Page } from "@efkit/ui-platform";
@Page(U, "/:id")
export class UserPage {}
@Page(L, "/")
export class UsersPage {}`,
    "src/modules/home/home.module.ts": `import { UseUi } from "@efkit/ui-platform";
@UseUi("/", { routes: /\\.home\\.ts$/ })
export class HomeModule {}`,
    "src/modules/home/index.home.ts": `import { Page } from "@efkit/ui-platform";
import { HomeRoute } from "./home.routes.js";
@Page(H, "/")
export class HomePage {}
@Page(R, HomeRoute.routes.Home)
export class RoutedPage {}`,
    "src/plain.ts": "export const x = 1;",
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, file), content);
  }

  it("join the prefix of each module onto its pages, and keep a Route expression as written", () => {
    const pages = projectPages(root, {});
    const paths = pages.flatMap((page) =>
      page.routes.flatMap((route) => ("path" in route ? [route.path] : [])),
    );
    expect(paths.sort()).toEqual(["/", "/users", "/users/:id"]);
    expect(pages.flatMap((page) => page.routes).some((route) => "expression" in route)).toBe(true);
  });

  it("joins as the server does", () => {
    expect(joinPath("/users", "/:id")).toBe("/users/:id");
    expect(joinPath("/users", "/")).toBe("/users");
    expect(joinPath("/", "/")).toBe("/");
    expect(joinPath("/", "/x")).toBe("/x");
  });

  it("fail, naming the file, when a prefix is not a string literal", () => {
    mkdirSync(join(root, "src/bad"), { recursive: true });
    writeFileSync(
      join(root, "src/bad/bad.module.ts"),
      `import { UseUi } from "@efkit/ui-platform";\nconst prefix = "/x";\n@UseUi(prefix, { routes: "./*.ts" })\nexport class Bad {}`,
    );
    expect(() => projectPages(root, {})).toThrow("/src/bad/bad.module.ts");
  });
});
