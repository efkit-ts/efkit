import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Formats Markdown with the repository's Oxfmt configuration.
export function formatMarkdown(markdown) {
  const directory = mkdtempSync(join(tmpdir(), "efkit-markdown-"));
  try {
    const file = join(directory, "document.md");
    writeFileSync(file, markdown);
    execFileSync(
      join(import.meta.dirname, "../node_modules/.bin/oxfmt"),
      ["--config", join(import.meta.dirname, "../.oxfmtrc.json"), file],
      { stdio: "ignore" },
    );
    return readFileSync(file, "utf8");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
