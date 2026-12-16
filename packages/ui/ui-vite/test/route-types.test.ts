import { parseAst } from "vite";
import { describe, expect, it } from "vitest";
import type { SyntaxNode } from "../src/syntax/index.js";
import { globRegExp } from "../src/lib/glob-regexp.js";
import { pageRoutes } from "../src/services/page-routes.js";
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
