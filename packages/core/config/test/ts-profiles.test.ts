import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { API, formatDiagnostics } from "tsrs/sync";
import { describe, expect, it } from "vitest";

async function diagnostics(profile: string, source: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "efkit-config-"));
  try {
    await mkdir(join(directory, "node_modules/@efkit"), { recursive: true });
    await mkdir(join(directory, "node_modules/@types"), { recursive: true });
    await symlink(
      fileURLToPath(new URL("../", import.meta.url)),
      join(directory, "node_modules/@efkit/config"),
      "dir",
    );
    await symlink(
      fileURLToPath(new URL("../../../../node_modules/@types/node", import.meta.url)),
      join(directory, "node_modules/@types/node"),
      "dir",
    );
    await writeFile(
      join(directory, "tsconfig.json"),
      JSON.stringify({
        extends: `@efkit/config/${profile}`,
        include: ["index.ts"],
      }),
    );
    await writeFile(join(directory, "index.ts"), source);
    using api = new API({ cwd: directory });
    const config = join(directory, "tsconfig.json");
    const project = api.createSnapshot({ openProjects: [config] }).getConfiguredProject(config);
    if (!project) {
      throw new Error("Cannot open consumer configuration");
    }
    return formatDiagnostics(
      project.program.getSemanticDiagnostics(join(directory, "index.ts")),
      api,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

describe("published TypeScript profiles", () => {
  it("enforces strict checking when consumed by package specifier outside the repo", async () => {
    expect(
      await diagnostics("ts-config.json", "export function read(value) { return value; }"),
    ).toContain("implicitly has an 'any' type");
  });

  it("keeps module globals portable", async () => {
    const source = "export const pid: number = process.pid;";
    expect(await diagnostics("ts-config.module.json", source)).toContain("process");
  });

  it.each(["ts-config.app.json", "ts-config.tooling.json"])(
    "%s gives consumers explicit Node types",
    async (profile) => {
      expect(await diagnostics(profile, "export const pid: number = process.pid;")).toBe("");
    },
  );

  it("provides both browser and Node types to Ripple applications", async () => {
    expect(
      await diagnostics(
        "ts-config.ripple.json",
        "export const title: string = document.title; export const pid: number = process.pid;",
      ),
    ).toBe("");
  });
});
