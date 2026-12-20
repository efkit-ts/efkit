import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { compileProject } from "./support/compile-project.js";

describe("generated capability matrix", () => {
  beforeAll(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
  });
  afterAll(() => {
    vi.restoreAllMocks();
  });

  it.each(compileProject.groups[1]!)(
    "compiles and lints $spec.capability/$adapter for module:add and feature:add",
    async (entry) => {
      await compileProject.runCapability(entry);
    },
    120_000,
  );
});
