import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("verifies retained cache entries do not retain caller arguments in a GC-enabled process", () => {
  const root = fileURLToPath(new URL("../../../../", import.meta.url));
  const vitest = fileURLToPath(
    new URL("../../../../node_modules/vitest/vitest.mjs", import.meta.url),
  );
  const fixture = fileURLToPath(new URL("./runtime.test.ts", import.meta.url));
  const output = execFileSync(
    process.execPath,
    [
      "--expose-gc",
      vitest,
      "run",
      "--pool=threads",
      fixture,
      "-t",
      "releases (transient caller|caller arguments)",
    ],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 30_000,
      env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" },
    },
  );
  expect(output).toMatch(/Tests\s+2 passed/);
});
