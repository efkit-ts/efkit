import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

await test("the command prints a greeting and exits", () => {
  const result = spawnSync(process.execPath, ["dist/index.js", "hello"], { encoding: "utf8" });
  if (result.error) {
    throw result.error;
  }
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Hello, Ada!/);
});
