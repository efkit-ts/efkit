import type { CreateInput } from "../../contracts/dtos/create.dto.js";
import { FileWriter } from "../../../../contracts/abstracts/file-writer.abstract.js";
import { PathResolver } from "../../../../contracts/abstracts/path-resolver.abstract.js";
import { TemplateRenderer } from "../../../../contracts/abstracts/template-renderer.abstract.js";
import { versions } from "../../../../contracts/consts/versions.js";
import { sourceLinks } from "../../../../lib/source-links.lib.js";

type Efkit = (name: string) => string;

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
    this.checkUi(input);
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
    const create = source ? `link:${this.paths.join(source, "apps/efkit")}` : "latest";
    const manifest = JSON.stringify(
      input.ui
        ? this.uiManifest(input, efkit, create)
        : this.defaultManifest(input, efkit, create, bun),
      null,
      2,
    );
    const data = { ...input, manifest, bun };
    const generated = await this.generated(input, data);
    const written = generated
      .filter((file) => file.path !== "pnpm-workspace.yaml" || input.packageManager === "pnpm")
      .map((file) => {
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
        return { target, content: file.content };
      });
    await Promise.all(
      written.map((file) => this.files.create(file.target, file.content, input.force)),
    );
    console.log(`run: ${input.packageManager} install`);
    return directory;
  }

  private checkUi(input: CreateInput) {
    if (input.ui === undefined) {
      return;
    }
    if (input.ui !== "ripple" && input.ui !== "react") {
      throw new Error(`Unknown UI runtime "${input.ui}"; use ripple or react`);
    }
    if (input.cli) {
      throw new Error("--ui and --cli cannot be combined");
    }
  }

  /** The default application's files, or, for a UI, those with the UI template laid over them. */
  private async generated(input: CreateInput, data: Readonly<Record<string, unknown>>) {
    const files = await this.templates.files("app/default", data);
    const unwanted = [
      ...(input.ui ? ["tsdown.config.ts", "src/cli.ts"] : []),
      ...(input.cli ? [] : ["src/infrastructure/logging/"]),
    ];
    const kept = files.filter(
      (file) => !unwanted.some((path) => file.path.replaceAll("\\", "/").startsWith(path)),
    );
    if (!input.ui) {
      return kept;
    }
    const ui = await this.templates.files(`app/ui-${input.ui}`, data);
    const replaced = new Set(ui.map((file) => file.path));
    return [...kept.filter((file) => !replaced.has(file.path)), ...ui];
  }

  private defaultManifest(input: CreateInput, efkit: Efkit, create: string, bun: boolean) {
    const platform = bun ? "@effect/platform-bun" : "@effect/platform-node";
    const dependencies: Record<string, string> = {
      // The entrypoints import the adapter of the selected runtime.
      [platform]: versions[platform]!,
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
      "@efkit/create": create,
      [bun ? "bun-types" : "@types/node"]: versions[bun ? "bun-types" : "@types/node"]!,
      oxlint: versions["oxlint"]!,
      oxfmt: versions["oxfmt"]!,
      tsdown: versions["tsdown"]!,
      tsrs: versions["tsrs"]!,
      typescript: versions["typescript"]!,
      vitest: versions["vitest"]!,
    };
    return this.manifest(input, devDependencies, dependencies, {
      build: "tsdown",
      start: `${input.runtime} dist/index.js`,
    });
  }

  private uiManifest(input: CreateInput, efkit: Efkit, create: string) {
    const platform = input.runtime === "bun" ? "@effect/platform-bun" : "@effect/platform-node";
    const dependencies: Record<string, string> = {
      "@effect/platform-browser": versions["@effect/platform-browser"]!,
      [platform]: versions[platform]!,
      "@efkit/app": efkit("app"),
      "@efkit/core": efkit("core"),
      "@efkit/events": efkit("events"),
      "@efkit/http": efkit("http"),
      "@efkit/ui-platform": efkit("ui-platform"),
      effect: versions["effect"]!,
      // The component runtime the application chose: its Efkit package, and the library itself.
      ...(input.ui === "react"
        ? {
            "@efkit/ui-platform-react": efkit("ui-platform-react"),
            react: versions["react"]!,
            "react-dom": versions["react-dom"]!,
          }
        : {
            "@efkit/ui-platform-ripple": efkit("ui-platform-ripple"),
            ripple: versions["ripple"]!,
          }),
    };
    const devDependencies: Record<string, string> = {
      "@effect/tsgo": versions["@effect/tsgo"]!,
      "@efkit/compiler": efkit("compiler"),
      "@efkit/config": efkit("config"),
      "@efkit/create": create,
      ...(input.ui === "react"
        ? {
            "@types/react": versions["@types/react"]!,
            "@types/react-dom": versions["@types/react-dom"]!,
          }
        : {}),
      "@efkit/vite": efkit("ui-vite"),
      "@tailwindcss/vite": versions["@tailwindcss/vite"]!,
      "@types/node": versions["@types/node"]!,
      ...(input.runtime === "bun" ? { "bun-types": versions["bun-types"]! } : {}),
      oxlint: versions["oxlint"]!,
      oxfmt: versions["oxfmt"]!,
      tailwindcss: versions["tailwindcss"]!,
      tsrs: versions["tsrs"]!,
      typescript: versions["typescript"]!,
      vite: versions["vite"]!,
      vitest: versions["vitest"]!,
    };
    return this.manifest(input, devDependencies, dependencies, {
      dev: "vite",
      build: "vite build",
      routes: "efkit-routes",
      // Vite builds and serves in development on Node; the built server runs on the chosen runtime.
      start: `${input.runtime} dist/server/main.js`,
    });
  }

  private manifest(
    input: CreateInput,
    devDependencies: Record<string, string>,
    dependencies: Record<string, string>,
    scripts: Record<string, string>,
  ) {
    return {
      name: input.name,
      version: "0.0.0",
      private: true,
      type: "module",
      ...(input.packageManager === "pnpm" ? { packageManager: "pnpm@12.30.1" } : {}),
      efkit: { packageManager: input.packageManager },
      scripts: {
        ...scripts,
        typecheck: "effect-tsgo tsc --noEmit",
        lint: "effect-tsgo oxlint --type-aware",
        test: "vitest run",
        format: "oxfmt",
      },
      dependencies,
      devDependencies,
    };
  }
}
