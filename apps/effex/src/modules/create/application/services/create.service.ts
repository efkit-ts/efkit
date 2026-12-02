import { isAbsolute, join, relative, resolve, sep } from "node:path";
import type { CreateInput } from "../../contracts/dtos/create.dto.js";
import { FileWriter } from "../../../../contracts/abstracts/file-writer.abstract.js";
import { Installer } from "../../../../contracts/abstracts/installer.abstract.js";
import { TemplateRenderer } from "../../../../contracts/abstracts/template-renderer.abstract.js";
import { versions } from "../../../../contracts/consts/versions.js";

export class CreateService {
  constructor(
    private readonly files: FileWriter,
    private readonly templates: TemplateRenderer,
    private readonly installer: Installer,
  ) {}

  async run(input: CreateInput) {
    if (!/^[a-z0-9][a-z0-9._-]*$/i.test(input.name) || input.name === "." || input.name === "..") {
      throw new Error(`Invalid project name "${input.name}"`);
    }
    const directory = resolve(input.name);
    if (
      (await this.files.exists(directory)) &&
      (await this.files.list(directory)).length &&
      !input.force
    ) {
      throw new Error(`Project directory is not empty: ${directory}; use --force to overwrite`);
    }
    const source = input.effexSource === undefined ? undefined : resolve(input.effexSource);
    const effex = (name: string) => (source ? `link:${join(source, "packages", name)}` : "latest");
    const dependencies: Record<string, string> = {
      "@effect/platform-node": versions["@effect/platform-node"]!,
      "@effex/app": effex("app"),
      "@effex/cli": effex("cli"),
      "@effex/core": effex("core"),
      "@effex/schema-cli": effex("schema-cli"),
      effect: versions["effect"]!,
      ...(input.cli
        ? {
            "@effex/logger": effex("logger"),
            "@effex/logger-consola": effex("logger-consola"),
            consola: versions["consola"]!,
          }
        : {}),
    };
    const devDependencies: Record<string, string> = {
      "@effect/tsgo": versions["@effect/tsgo"]!,
      "@effex/compiler": effex("compiler"),
      "@effex/config": effex("config"),
      "@effex/create": source ? `link:${join(source, "apps/effex")}` : "latest",
      [input.runtime === "bun" ? "bun-types" : "@types/node"]:
        versions[input.runtime === "bun" ? "bun-types" : "@types/node"]!,
      oxlint: versions["oxlint"]!,
      oxfmt: versions["oxfmt"]!,
      tsdown: versions["tsdown"]!,
      tsrs: versions["tsrs"]!,
      typescript: versions["typescript"]!,
      vitest: versions["vitest"]!,
    };
    const manifest = JSON.stringify(
      {
        name: input.name,
        version: "0.0.0",
        private: true,
        type: "module",
        ...(input.packageManager === "pnpm" ? { packageManager: "pnpm@12.23.0" } : {}),
        effex: { packageManager: input.packageManager },
        scripts: {
          build: "tsdown",
          start: `${input.runtime} dist/index.js`,
          typecheck: "effect-tsgo tsc --noEmit",
          lint: "effect-tsgo oxlint --type-aware",
          test: "vitest run",
          format: "oxfmt",
        },
        dependencies,
        devDependencies,
      },
      null,
      2,
    );
    const generated = await this.templates.files("app/default", {
      ...input,
      manifest,
      bun: input.runtime === "bun",
    });
    for (const file of generated) {
      if (!input.cli && file.path.replaceAll("\\", "/").startsWith("src/infrastructure/logging/")) {
        continue;
      }
      const target = resolve(directory, file.path);
      const path = relative(directory, target);
      if (!path || path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path)) {
        throw new Error(`Invalid template path ${file.path}`);
      }
      await this.files.create(target, file.content, input.force);
    }
    console.log(`run: ${input.packageManager} install`);
    if (input.install) {
      await this.installer.install(input.packageManager, directory);
    }
  }
}
