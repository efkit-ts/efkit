import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

describe("shared Oxlint profile", () => {
  it("requires braces for single-statement conditionals and loops", () => {
    const directory = mkdtempSync(join(tmpdir(), "efkit-oxlint-"));
    const source = join(directory, "index.ts");
    const lint = () =>
      spawnSync(
        process.execPath,
        [
          fileURLToPath(new URL("../../../../node_modules/oxlint/bin/oxlint", import.meta.url)),
          "--config",
          fileURLToPath(new URL("../oxlint.js", import.meta.url)),
          "--format",
          "unix",
          source,
        ],
        { encoding: "utf8" },
      );
    try {
      writeFileSync(
        source,
        "export function count(xs: number[]) { let n = 0; for (const x of xs) n += x; if (n) return n; return 0; }",
      );
      const invalid = lint();
      expect(invalid.status).toBe(1);
      expect(invalid.stdout).toContain("Expected { after 'for-of'");
      expect(invalid.stdout).toContain("Expected { after 'if'");

      writeFileSync(
        source,
        "export function count(xs: number[]) { let n = 0; for (const x of xs) { n += x; } if (n) { return n; } return 0; }",
      );
      expect(lint().status).toBe(0);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
