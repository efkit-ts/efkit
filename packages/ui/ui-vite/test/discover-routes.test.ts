import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseAst } from "vite";
import { afterAll, describe, expect, it } from "vitest";
import type { SyntaxNode } from "../src/syntax/index.js";
import { listActionFiles } from "../src/lib/list-action-files.js";
import { listSourceFiles } from "../src/lib/list-source-files.js";
import { discoverRoutes } from "../src/services/discover-routes.js";

const discover = (source: string, files: string[] = []) =>
  discoverRoutes({
    source,
    program: parseAst(source, { lang: "ts" }) as unknown as SyntaxNode,
    files: () => files,
  });

const app = (routes: string) => `import { UseUi } from "@efkit/ui-platform";
@UseUi({ path: "/", routes: ${routes} })
export class AppModule {}
`;

describe("discovering the routes of @UseUi", () => {
  it("leaves a glob to import.meta.glob, which reads it as Vite does", () => {
    const found = discover(app('"./modules/*/{pages,layouts}/*.ts"'))!;
    expect(found.listsFiles).toBe(false);
    expect(found.code).toContain(
      'routes: Object.values(import.meta.glob("./modules/*/{pages,layouts}/*.ts", { eager: true }))',
    );
  });

  it("imports the files a /regex/ or a new RegExp matches, by name", () => {
    const files = ["/src/a/a.pages.ts", "/src/b/b.pages.ts"];
    for (const value of ["/\\.pages\\.ts$/", 'new RegExp("\\\\.pages\\\\.ts$", "i")']) {
      const found = discover(app(value), files)!;
      expect(found.listsFiles).toBe(true);
      expect(found.code).toContain('import * as __efkitRoutes0 from "/src/a/a.pages.ts";');
      expect(found.code).toContain('import * as __efkitRoutes1 from "/src/b/b.pages.ts";');
      expect(found.code).toContain("routes: [__efkitRoutes0, __efkitRoutes1]");
    }
  });

  it("hands the pattern as written to the file listing", () => {
    let seen: RegExp | undefined;
    discoverRoutes({
      source: app("/\\.pages\\.ts$/i"),
      program: parseAst(app("/\\.pages\\.ts$/i"), { lang: "ts" }) as unknown as SyntaxNode,
      files: (pattern) => ((seen = pattern), []),
    });
    expect(seen?.source).toBe("\\.pages\\.ts$");
    expect(seen?.flags).toBe("i");
  });

  it("leaves a list of modules, another call and a UseUi from elsewhere alone", () => {
    expect(discover(app("[HomePage]"))).toBeUndefined();
    expect(
      discover('import { UseUi } from "other";\n@UseUi({ routes: "./x" })\nclass A {}'),
    ).toBeUndefined();
    expect(
      discover(
        'import { Page } from "@efkit/ui-platform";\n@Page(C, { routes: "./x" })\nclass A {}',
      ),
    ).toBeUndefined();
  });
});

describe("listing the files of a project", () => {
  const root = mkdtempSync(join(tmpdir(), "efkit-routes-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  for (const file of [
    "src/b/b.pages.ts",
    "src/a/a.pages.ts",
    "src/a/a.service.ts",
    "node_modules/x/x.pages.ts",
    "dist/y.pages.ts",
    ".hidden/z.pages.ts",
    "test/t.pages.ts",
    "src/a/a.test.ts",
    "src/a/a.spec.ts",
    "vite.config.ts",
    "src/a/a.d.ts",
    "src/a/.env.ts",
    "src/a/secrets.json",
    "src/a/key.pem",
    "src/generated/g.pages.ts",
    "src/b/draft.pages.ts",
    "src/b/keep.pages.ts",
    "src/c/c.pages.ts",
    "src/c/skip/s.pages.ts",
    "out/o.pages.ts",
  ]) {
    mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, file), "");
  }

  writeFileSync(join(root, ".gitignore"), "generated/\nout/\n*draft*\n!keep.pages.ts\n");
  writeFileSync(join(root, "src/c/.gitignore"), "skip/\n");

  it("are the ones whose path from the root the pattern matches, sorted, outside dependencies and builds", () => {
    expect(listSourceFiles(root, /\.pages\.ts$/)).toEqual([
      "/src/a/a.pages.ts",
      "/src/b/b.pages.ts",
      "/src/b/keep.pages.ts",
      "/src/c/c.pages.ts",
    ]);
    expect(listSourceFiles(root, /^\/src\/a\//)).toEqual([
      "/src/a/a.pages.ts",
      "/src/a/a.service.ts",
    ]);
  });

  it("leave out what a .gitignore ignores: the root's, a folder's, and a negated pattern re-includes", () => {
    // The root ignores the generated folder and out/, and every draft but keep; src/c ignores skip/.
    const found = listSourceFiles(root, /\.pages\.ts$/);
    expect(found).not.toContain("/src/generated/g.pages.ts");
    expect(found).not.toContain("/out/o.pages.ts");
    expect(found).not.toContain("/src/b/draft.pages.ts");
    expect(found).toContain("/src/b/keep.pages.ts");
    expect(found).not.toContain("/src/c/skip/s.pages.ts");
  });

  it("leave out dependencies and build output even with no .gitignore at all", () => {
    const bare = mkdtempSync(join(tmpdir(), "efkit-bare-"));
    for (const file of [
      "src/a.pages.ts",
      "node_modules/x/x.pages.ts",
      "dist/y.pages.ts",
      "coverage/z.pages.ts",
    ]) {
      mkdirSync(join(bare, file, ".."), { recursive: true });
      writeFileSync(join(bare, file), "");
    }
    expect(listSourceFiles(bare, /\.pages\.ts$/)).toEqual(["/src/a.pages.ts"]);
    rmSync(bare, { recursive: true, force: true });
  });

  it("never include what a pattern that matches everything must not bundle", () => {
    expect(listSourceFiles(root, /.*/)).toEqual([
      "/src/a/a.pages.ts",
      "/src/a/a.service.ts",
      "/src/b/b.pages.ts",
      "/src/b/keep.pages.ts",
      "/src/c/c.pages.ts",
    ]);
  });

  it("do not depend on where a global pattern stopped", () => {
    expect(listSourceFiles(root, /\.pages\.ts$/g)).toHaveLength(4);
  });
});

describe("listing the action files of a project", () => {
  const project = mkdtempSync(join(tmpdir(), "efkit-actions-"));
  afterAll(() => rmSync(project, { recursive: true, force: true }));
  const files: Record<string, string> = {
    "src/anywhere/bump.ts": '"use server";\nexport function bump() {}',
    "lib/quoted.mjs": "'use server'\nexport const x = 1",
    "src/commented.ts": '// the server\n/* more */\n"use server";\nexport function a() {}',
    "src/not-first.ts": 'import "x";\n"use server";\nexport function a() {}',
    "src/plain.ts": "export function a() {}",
    "src/types.d.ts": '"use server";\nexport {};',
    "node_modules/x/server.ts": '"use server";',
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(join(project, file, ".."), { recursive: true });
    writeFileSync(join(project, file), content);
  }

  it("are the files whose first statement is the directive, wherever they are and whatever they are called", () => {
    expect(listActionFiles(project)).toEqual([
      "/lib/quoted.mjs",
      "/src/anywhere/bump.ts",
      "/src/commented.ts",
    ]);
  });
});
