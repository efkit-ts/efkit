import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { API, formatDiagnostics } from "tsrs/sync";
import { describe, expect, it } from "vitest";

/**
 * The diagnostics of the one file a consumer checks under a published profile, as tsc prints
 * them. `react` links the React packages the workspace installed beside an application's own.
 */
async function diagnostics(
  profile: string,
  source: string,
  file = "index.ts",
  react = false,
): Promise<string> {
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
    for (const name of react ? ["react", "@types/react"] : []) {
      await symlink(
        fileURLToPath(
          new URL(`../../../ui/ui-platform-react/node_modules/${name}`, import.meta.url),
        ),
        join(directory, "node_modules", name),
        "dir",
      );
    }
    await writeFile(
      join(directory, "tsconfig.json"),
      JSON.stringify({ extends: `@efkit/config/${profile}`, include: [file] }),
    );
    await writeFile(join(directory, file), source);
    using api = new API({ cwd: directory });
    const config = join(directory, "tsconfig.json");
    const project = api.createSnapshot({ openProjects: [config] }).getConfiguredProject(config);
    if (!project) {
      throw new Error("Cannot open consumer configuration");
    }
    return formatDiagnostics(project.program.getSemanticDiagnostics(join(directory, file)), api);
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

  it("provides both browser and Node types to React applications", async () => {
    expect(
      await diagnostics(
        "ts-config.react.json",
        "export const title: string = document.title; export const pid: number = process.pid;",
      ),
    ).toBe("");
  });

  it("compiles a React component's JSX with the automatic runtime", async () => {
    expect(
      await diagnostics(
        "ts-config.react.json",
        "export const Title = ({ name }: { readonly name: string }) => <h1>{name}</h1>;",
        "index.tsx",
        true,
      ),
    ).toBe("");
  });
});
