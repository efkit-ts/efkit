import type { CreateInput } from "../../contracts/dtos/create.dto.js";
import { FileWriter } from "../../../../contracts/abstracts/file-writer.abstract.js";
import { PathResolver } from "../../../../contracts/abstracts/path-resolver.abstract.js";
import { TemplateRenderer } from "../../../../contracts/abstracts/template-renderer.abstract.js";
import { versions } from "../../../../contracts/consts/versions.js";
import { sourceLinks } from "../../../../lib/source-links.lib.js";

export class CreateService {
  constructor(
    private readonly files: FileWriter,
    private readonly paths: PathResolver,
    private readonly templates: TemplateRenderer,
  ) {}

  async run(input: CreateInput): Promise<string> {
    if (!/^[a-z0-9][a-z0-9._-]*$/i.test(input.name) || input.name === "." || input.name === "..") {
      throw new Error(`Invalid project name "${input.name}"`);
    }
    const directory = this.paths.resolve(input.name);
    if (
      (await this.files.exists(directory)) &&
      (await this.files.list(directory)).length &&
      !input.force
    ) {
      throw new Error(`Project directory is not empty: ${directory}; use --force to overwrite`);
    }
    const source =
      input.efkitSource === undefined ? undefined : this.paths.resolve(input.efkitSource);
    const links = source && (await sourceLinks(this.files, this.paths, source));
    const efkit = (name: string) => (links ? links(name) : "latest");
    const bun = input.runtime === "bun";
    const dependencies: Record<string, string> = {
      // The entrypoints import the adapter of the selected runtime.
      [bun ? "@effect/platform-bun" : "@effect/platform-node"]:
        versions[bun ? "@effect/platform-bun" : "@effect/platform-node"]!,
      "@efkit/app": efkit("app"),
      "@efkit/cli": efkit("cli"),
      "@efkit/core": efkit("core"),
      "@efkit/events": efkit("events"),
      "@efkit/schema": efkit("schema"),
      "@efkit/schema-cli": efkit("schema-cli"),
      effect: versions["effect"]!,
      ...(input.cli
        ? {
            "@efkit/logger": efkit("logger"),
            "@efkit/logger-consola": efkit("logger-consola"),
            consola: versions["consola"]!,
          }
        : {}),
    };
    const devDependencies: Record<string, string> = {
      "@effect/tsgo": versions["@effect/tsgo"]!,
      "@efkit/compiler": efkit("compiler"),
      "@efkit/config": efkit("config"),
      "@efkit/create": source ? `link:${this.paths.join(source, "apps/efkit")}` : "latest",
      [bun ? "bun-types" : "@types/node"]: versions[bun ? "bun-types" : "@types/node"]!,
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
        efkit: { packageManager: input.packageManager },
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
      bun,
    });
    for (const file of generated) {
      if (file.path === "pnpm-workspace.yaml" && input.packageManager !== "pnpm") {
        continue;
      }
      if (!input.cli && file.path.replaceAll("\\", "/").startsWith("src/infrastructure/logging/")) {
        continue;
      }
      const target = this.paths.resolve(directory, file.path);
      const path = this.paths.relative(directory, target);
      if (
        !path ||
        path === ".." ||
        path.startsWith(`..${this.paths.sep}`) ||
        this.paths.isAbsolute(path)
      ) {
        throw new Error(`Invalid template path ${file.path}`);
      }
      await this.files.create(target, file.content, input.force);
    }
    console.log(`run: ${input.packageManager} install`);
    return directory;
  }
}
