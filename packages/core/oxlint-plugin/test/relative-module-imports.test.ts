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
mkdirSync(join(root, "src/modules/users/pages"), { recursive: true });
mkdirSync(join(root, "src/shared/lib"), { recursive: true });
mkdirSync(join(root, "scripts"), { recursive: true });
writeFileSync(join(root, "package.json"), JSON.stringify({ name: "app" }));

const file = (path: string) => join(root, path);
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

tester.run("relative-module-imports", relativeModuleImports, {
  valid: [
    {
      // Two parent traversals are allowed.
      filename: file("src/modules/users/pages/users.pages.ts"),
      code: 'import { value } from "../../users/services/users.service";',
    },
    {
      // A module's own files may use its alias.
      filename: file("src/modules/users/pages/users.pages.ts"),
      code: 'import { value } from "@modules/users/services/users.service";',
    },
    {
      // Shared code and external packages use aliases or package names.
      filename: file("src/modules/users/pages/users.pages.ts"),
      code: 'import { value } from "@shared/lib/money.lib"; import { Effect } from "effect";',
    },
    {
      // Files outside the configured source root are not checked.
      filename: file("scripts/tool.ts"),
      code: 'import { value } from "../../../outside";',
    },
  ],
  invalid: [
    {
      filename: file("src/modules/users/pages/users.pages.ts"),
      code: 'import { value } from "../../../shared/lib/money.lib";',
      errors: [{ messageId: "alias" }],
    },
    {
      filename: file("src/modules/users/pages/users.pages.ts"),
      code: 'export { value } from "../../../shared/lib/money.lib"; export * from "../../../../outside"; const lazy = import("../../../../outside");',
      errors: [{ messageId: "alias" }, { messageId: "alias" }, { messageId: "alias" }],
    },
    {
      filename: file("src/shared/lib/money.lib.ts"),
      code: 'import { value } from "./../../../outside";',
      errors: [{ messageId: "alias" }],
    },
  ],
});
