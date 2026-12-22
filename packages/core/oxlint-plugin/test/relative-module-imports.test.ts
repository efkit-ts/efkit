import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RuleTester } from "oxlint/plugins-dev";
import { afterAll, describe, it } from "vitest";
import relativeModuleImports from "../src/rules/relative-module-imports.js";

RuleTester.describe = describe;
RuleTester.it = (name, fn) => it(name, fn);

const root = mkdtempSync(join(tmpdir(), "efkit-relative-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
for (const path of [
  "src/modules/users/services",
  "src/modules/users/pages",
  "src/modules/site/pages",
  "src/shared/lib",
]) {
  mkdirSync(join(root, path), { recursive: true });
}
for (const file of [
  "src/modules/users/services/users.service.ts",
  "src/modules/users/pages/users.pages.ts",
  "src/modules/site/pages/home.pages.ts",
  "src/shared/lib/money.lib.ts",
]) {
  writeFileSync(join(root, file), "export const value = 1;");
}
writeFileSync(join(root, "package.json"), JSON.stringify({ name: "app" }));
writeFileSync(
  join(root, "tsconfig.json"),
  JSON.stringify({
    compilerOptions: {
      baseUrl: ".",
      paths: { "@modules/*": ["./src/modules/*"], "@shared/*": ["./src/shared/*"] },
    },
  }),
);
const file = (path: string) => join(root, path);

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

tester.run("relative-module-imports", relativeModuleImports, {
  valid: [
    {
      // The module's own files by a relative path.
      filename: file("src/modules/users/pages/users.pages.ts"),
      code: 'import { value } from "../services/users.service";',
    },
    {
      // Another module, and shared code, by the alias.
      filename: file("src/modules/users/pages/users.pages.ts"),
      code: 'import { value } from "@modules/site/pages/home.pages"; import { value as money } from "@shared/lib/money.lib";',
    },
    {
      // A file outside any module has no module of its own.
      filename: file("src/shared/lib/money.lib.ts"),
      code: 'import { value } from "@modules/users/services/users.service";',
    },
    {
      filename: file("src/modules/users/pages/users.pages.ts"),
      code: 'import { Effect } from "effect";',
    },
  ],
  invalid: [
    {
      filename: file("src/modules/users/pages/users.pages.ts"),
      code: 'import { value } from "@modules/users/services/users.service";',
      errors: [{ messageId: "relative" }],
    },
    {
      filename: file("src/modules/users/pages/users.pages.ts"),
      code: 'export { value } from "@modules/users/services/users.service"; const lazy = import("@modules/users/services/users.service");',
      errors: [{ messageId: "relative" }, { messageId: "relative" }],
    },
  ],
});
