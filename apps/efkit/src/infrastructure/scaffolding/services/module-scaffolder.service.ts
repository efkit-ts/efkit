import { generateApiPaths } from "@efkit/client-fetch";
import { Effect } from "effect";
import { CommandLine } from "effect/process";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import type { ScaffoldInput } from "../../../contracts/dtos/scaffold.dto.js";
import { FileWriter } from "../../../contracts/abstracts/file-writer.abstract.js";
import { Installer } from "../../../contracts/abstracts/installer.abstract.js";
import { ModuleScaffolder } from "../../../contracts/abstracts/module-scaffolder.abstract.js";
import { TemplateRenderer } from "../../../contracts/abstracts/template-renderer.abstract.js";
import { capabilities } from "../../../contracts/consts/capabilities.js";
import { featureSupport } from "../../../contracts/consts/feature-support.js";
import { versions } from "../../../contracts/consts/versions.js";
import { moduleName } from "../../../lib/module-name.lib.js";
import { patchModule } from "../../../lib/patch-module.lib.js";
import { fromPromise } from "../../../lib/promise.lib.js";

export class TemplateModuleScaffolder extends ModuleScaffolder {
  constructor(
    private readonly files: FileWriter,
    private readonly templates: TemplateRenderer,
    private readonly installer: Installer,
  ) {
    super();
  }

  addModule(input: ScaffoldInput) {
    return this.scaffold(input, false);
  }

  addFeature(input: ScaffoldInput) {
    return this.scaffold(input, true);
  }

  private scaffold(input: ScaffoldInput, feature: boolean) {
    return Effect.flatMap(
      fromPromise(() => this.write(input, feature)),
      (manager) =>
        manager === undefined ? Effect.void : this.installer.install(manager, process.cwd()),
    );
  }

  private async write(input: ScaffoldInput, feature: boolean): Promise<string | undefined> {
    const name = moduleName(input.name);
    const directory = resolve("src/modules", name.kebab);
    const modulePath = join(directory, `${name.kebab}.module.ts`);
    const appPath = resolve("src/app.ts");
    const manifestPath = resolve("package.json");
    if (feature && !(await this.files.exists(modulePath))) {
      throw new Error(`module "${input.name}" not found: expected ${modulePath}`);
    }
    if (!feature && (await this.files.exists(modulePath)) && !input.force) {
      throw new Error(`Module already exists: ${modulePath}`);
    }
    const current = feature ? await this.files.read(modulePath) : "";
    if (feature && input.spec.detect.test(current)) {
      throw new Error(`${name.pascal}Module already uses ${input.spec.capability}`);
    }
    if (feature) {
      const existing = capabilities.filter((spec) => spec.detect.test(current));
      for (const spec of existing) {
        if (!featureSupport[spec.capability].includes(input.spec.capability)) {
          throw new Error(
            `feature "${input.spec.capability}" is not supported on ${name.pascal}Module using ${spec.capability}`,
          );
        }
      }
    }
    const folder = `${input.spec.capability}/${input.spec.template ?? input.adapter}`;
    const paths =
      input.spec.capability === "client" && input.adapter === "fetch"
        ? generateApiPaths({
            openapi: "3.1.0",
            info: { title: name.pascal, version: "1.0.0" },
            paths: {
              [`/${name.kebab}`]: {
                get: { responses: { "200": { description: "Response" } } },
              },
            },
          })
        : "";
    const data = { name: name.kebab, adapter: input.adapter, paths };
    const imports = await this.templates.fragment(`${folder}/imports.hbs`, data);
    const declarations = await this.templates.fragment(`${folder}/declarations.hbs`, data);
    const decorators = await this.templates.fragment(`${folder}/decorators.hbs`, data);
    const extra = await this.templates.files(`${folder}/files`, data);
    const packages = JSON.parse(
      await this.templates.fragment(`${folder}/packages.json.hbs`, data),
    ) as {
      dependencies: string[];
      devDependencies: string[];
    };
    let updatedModule: string;
    let updatedApp: string | undefined;
    try {
      const base = feature
        ? current
        : `import { Module } from "@efkit/core";\n\n@Module()\nexport class ${name.pascal}Module {}\n`;
      updatedModule = patchModule(base, imports, declarations, decorators, false);
      if (!feature) {
        const app = await this.files.read(appPath);
        updatedApp = patchModule(
          app,
          `import { ${name.pascal}Module } from "./modules/${name.kebab}/${name.kebab}.module.js";`,
          "",
          `@UseModule(${name.pascal}Module)`,
          true,
        );
        if (
          !/\bUseModule\b/.test(
            app.split("\n").find((line) => line.includes('from "@efkit/core"')) ?? "",
          )
        ) {
          updatedApp = updatedApp.replace(
            /import \{ ([^}]+) \} from "@efkit\/core";/,
            'import { $1, UseModule } from "@efkit/core";',
          );
        }
      }
    } catch (error) {
      throw new Error(
        `cannot patch ${feature ? modulePath : appPath}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
    const manifest = JSON.parse(await this.files.read(manifestPath)) as Record<string, unknown>;
    const dependencies = { ...(manifest["dependencies"] as Record<string, string> | undefined) };
    const devDependencies = {
      ...(manifest["devDependencies"] as Record<string, string> | undefined),
    };
    const version = (pkg: string) =>
      pkg.startsWith("@efkit/")
        ? input.efkitSource
          ? `link:${resolve(input.efkitSource, "packages", pkg.slice(7))}`
          : "latest"
        : (versions[pkg] ??
          (() => {
            throw new Error(`No version configured for ${pkg}`);
          })());
    for (const pkg of packages.dependencies) {
      dependencies[pkg] ??= version(pkg);
    }
    for (const pkg of packages.devDependencies) {
      devDependencies[pkg] ??= version(pkg);
    }
    manifest["dependencies"] = dependencies;
    manifest["devDependencies"] = devDependencies;
    for (const file of extra) {
      const target = resolve(directory, file.path);
      const path = relative(directory, target);
      if (!path || path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path)) {
        throw new Error(`Invalid template path ${file.path}`);
      }
      if ((await this.files.exists(target)) && !input.force) {
        throw new Error(
          feature
            ? `feature "${input.spec.capability}" cannot be added: ${target} already exists; merge it manually or choose another adapter`
            : `File already exists: ${target}`,
        );
      }
    }
    if (feature) {
      await this.files.patch(modulePath, updatedModule);
    } else {
      await this.files.create(modulePath, updatedModule, input.force);
    }
    for (const file of extra) {
      await this.files.create(resolve(directory, file.path), file.content, input.force);
    }
    if (updatedApp !== undefined) {
      await this.files.patch(appPath, updatedApp);
    }
    await this.files.patch(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    const config = manifest["efkit"];
    const configuredManager =
      config && typeof config === "object" && "packageManager" in config
        ? config.packageManager
        : undefined;
    const manager =
      typeof configuredManager === "string" &&
      ["pnpm", "npm", "yarn", "bun"].includes(configuredManager)
        ? configuredManager
        : typeof manifest["packageManager"] === "string"
          ? manifest["packageManager"].split("@")[0]!
          : "pnpm";
    console.log(`run: ${CommandLine.display([manager, "install"])}`);
    return input.install ? manager : undefined;
  }
}
