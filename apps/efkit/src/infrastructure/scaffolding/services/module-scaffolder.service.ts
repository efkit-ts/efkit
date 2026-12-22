import { Effect } from "effect";
import { CommandLine } from "effect/process";
import type { DatabaseOrm, ScaffoldInput } from "../../../contracts/dtos/scaffold.dto.js";
import { FileWriter } from "../../../contracts/abstracts/file-writer.abstract.js";
import { Installer } from "../../../contracts/abstracts/installer.abstract.js";
import { ModuleScaffolder } from "../../../contracts/abstracts/module-scaffolder.abstract.js";
import { PathResolver } from "../../../contracts/abstracts/path-resolver.abstract.js";
import { TemplateRenderer } from "../../../contracts/abstracts/template-renderer.abstract.js";
import { capabilities } from "../../../contracts/consts/capabilities.js";
import { featureSupport } from "../../../contracts/consts/feature-support.js";
import { versions } from "../../../contracts/consts/versions.js";
import { addArrayEntry } from "../../../lib/add-array-entry.lib.js";
import { moduleName } from "../../../lib/module-name.lib.js";
import { declareModuleSettings } from "../../../lib/module-settings.lib.js";
import { patchModule } from "../../../lib/patch-module.lib.js";
import { fromPromise } from "../../../lib/promise.lib.js";
import { sourceLinks } from "../../../lib/source-links.lib.js";
import { generateApiPaths } from "../../schemas/services/openapi-paths.service.js";

type ScaffoldPackages = { dependencies: string[]; devDependencies: string[] };
type ScaffoldFile = { path: string; content: string };

/** What one database choice adds around a feature module. */
interface DatabasePlan {
  readonly imports: string;
  readonly decorators: string;
  /** Written inside the module directory, like the capability's own files. */
  readonly files: readonly ScaffoldFile[];
  readonly packages: ScaffoldPackages;
  /** The module's entity or table schema, and its entry in the connection's entity list. */
  readonly entity: ScaffoldFile;
  readonly entities: ScaffoldFile | undefined;
  /** Added only for a connection the project does not declare yet. */
  readonly connection?: {
    readonly module: ScaffoldFile;
    readonly env: ScaffoldFile;
    /** The app composition, absent when the app already imports `DatabaseModule`. */
    readonly app: { readonly imports: string; readonly decorators: string } | undefined;
  };
}

/** The file that declares a module's entity or table. */
const entityTemplates: Record<DatabaseOrm, string> = {
  "mikro-orm": "module/entity.ts.hbs",
  typeorm: "module/entity.ts.hbs",
  drizzle: "module/schema.ts.hbs",
};

/** How a connection file lists its entities. Drizzle tables are listed nowhere. */
const entityLists: Record<
  DatabaseOrm,
  | {
      /** The template that creates the connection file. */
      readonly template: string;
      readonly array: (connection: string) => string;
      readonly entry: (entity: string) => string;
    }
  | undefined
> = {
  "mikro-orm": {
    template: "connection/entities.ts.hbs",
    array: (connection) => `${identifier(connection)}Entities`,
    entry: (entity) => entity,
  },
  typeorm: {
    template: "connection/data-source.ts.hbs",
    array: () => "entities",
    entry: (entity) => `${entity}Schema`,
  },
  drizzle: undefined,
};

/** The environment variable of a connection: its name upper-cased, `-` as `_`. */
function envName(connection: string): string {
  return `${connection.toUpperCase().replaceAll("-", "_")}_DATABASE_URL`;
}

/** The identifier a connection's entity list is exported as; the same value the templates render. */
function identifier(connection: string): string {
  return connection
    .replace(/[-_]+(.)/g, (_, letter: string) => letter.toUpperCase())
    .replace(/^./, (letter) => letter.toLowerCase());
}

export class TemplateModuleScaffolder extends ModuleScaffolder {
  constructor(
    private readonly files: FileWriter,
    private readonly paths: PathResolver,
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
    const directory = this.paths.resolve("src/modules", name.kebab);
    const modulePath = this.paths.join(directory, `${name.kebab}.module.ts`);
    const appPath = this.paths.resolve("src/app.ts");
    const manifestPath = this.paths.resolve("package.json");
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
    const data = {
      name: name.kebab,
      adapter: input.adapter,
      paths,
      settings: input.spec.settings?.[input.adapter],
    };
    const imports = await this.templates.fragment(`${folder}/imports.hbs`, data);
    const declarations = await this.templates.fragment(`${folder}/declarations.hbs`, data);
    const decorators = await this.templates.fragment(`${folder}/decorators.hbs`, data);
    const settings = data.settings
      ? await this.templates.fragment(`${folder}/settings.hbs`, data)
      : undefined;
    const extra = await this.templates.files(`${folder}/files`, data);
    const packages = JSON.parse(
      await this.templates.fragment(`${folder}/packages.json.hbs`, data),
    ) as ScaffoldPackages;
    const database = input.database ? await this.planDatabase(input, name) : undefined;
    const extraFiles = [...extra, ...(database?.files ?? [])];
    if (database) {
      packages.dependencies.push(...database.packages.dependencies);
      packages.devDependencies.push(...database.packages.devDependencies);
    }
    let updatedModule: string;
    let updatedApp: string | undefined;
    try {
      const empty = `import { Module } from "@efkit/core";\n\n@Module()\nexport class ${name.pascal}Module {}\n`;
      updatedModule = patchModule(
        feature ? current : empty,
        imports,
        declarations,
        decorators,
        false,
      );
      // The module owns the settings its adapter reads; each configured adapter adds a section.
      if (settings !== undefined) {
        updatedModule = declareModuleSettings(updatedModule, name, settings);
      }
      if (database) {
        updatedModule = patchModule(
          updatedModule,
          database.imports,
          "",
          database.decorators,
          false,
        );
      }
      if (!feature) {
        // The database module is composed before the feature so it precedes it in the app.
        const composition = database?.connection?.app;
        const app = await this.files.read(appPath);
        updatedApp = this.composeModule(
          composition
            ? patchModule(app, composition.imports, "", composition.decorators, true)
            : app,
          name,
        );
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
    const links =
      input.efkitSource &&
      (await sourceLinks(this.files, this.paths, this.paths.resolve(input.efkitSource)));
    const version = (pkg: string): string => {
      if (pkg.startsWith("@efkit/")) {
        return links ? links(pkg.slice(7)) : "latest";
      }
      const pinned = versions[pkg];
      if (pinned === undefined) {
        throw new Error(`No version configured for ${pkg}`);
      }
      return pinned;
    };
    for (const pkg of packages.dependencies) {
      dependencies[pkg] ??= version(pkg);
    }
    for (const pkg of packages.devDependencies) {
      devDependencies[pkg] ??= version(pkg);
    }
    manifest["dependencies"] = dependencies;
    manifest["devDependencies"] = devDependencies;
    if (database && (await this.files.exists(database.entity.path)) && !input.force) {
      throw new Error(`File already exists: ${database.entity.path}`);
    }
    const conflicts = await Promise.all(
      extraFiles.map(async (file): Promise<Error | undefined> => {
        const target = this.paths.resolve(directory, file.path);
        const path = this.paths.relative(directory, target);
        if (
          !path ||
          path === ".." ||
          path.startsWith(`..${this.paths.sep}`) ||
          this.paths.isAbsolute(path)
        ) {
          return new Error(`Invalid template path ${file.path}`);
        }
        if (input.force || !(await this.files.exists(target))) {
          return undefined;
        }
        return new Error(
          feature
            ? `feature "${input.spec.capability}" cannot be added: ${target} already exists; merge it manually or choose another adapter`
            : `File already exists: ${target}`,
        );
      }),
    );
    const conflict = conflicts.find((error) => error !== undefined);
    if (conflict) {
      throw conflict;
    }
    if (feature) {
      await this.files.patch(modulePath, updatedModule);
    } else {
      await this.files.create(modulePath, updatedModule, input.force);
    }
    await Promise.all(
      extraFiles.map((file) =>
        this.files.create(this.paths.resolve(directory, file.path), file.content, input.force),
      ),
    );
    if (database) {
      await this.writeDatabase(database, input.force);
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
    const declared =
      typeof manifest["packageManager"] === "string"
        ? manifest["packageManager"].split("@")[0]!
        : "pnpm";
    const manager =
      typeof configuredManager === "string" &&
      ["pnpm", "npm", "yarn", "bun"].includes(configuredManager)
        ? configuredManager
        : declared;
    console.log(`run: ${CommandLine.display([manager, "install"])}`);
    return input.install ? manager : undefined;
  }

  /** Adds `module` to the app's composition, importing `UseModule` where the app does not yet. */
  private composeModule(app: string, name: ReturnType<typeof moduleName>): string {
    const composed = patchModule(
      app,
      `import { ${name.pascal}Module } from "./modules/${name.kebab}/${name.kebab}.module.js";`,
      "",
      `@UseModule(${name.pascal}Module)`,
      true,
    );
    if (
      /\bUseModule\b/.test(
        app.split("\n").find((line) => line.includes('from "@efkit/core"')) ?? "",
      )
    ) {
      return composed;
    }
    return composed.replace(
      /import \{ ([^}]+) \} from "@efkit\/core";/,
      'import { $1, UseModule } from "@efkit/core";',
    );
  }

  /** Renders what the database choice adds around the module, reading the files it will patch. */
  private async planDatabase(input: ScaffoldInput, name: ReturnType<typeof moduleName>) {
    const choice = input.database!;
    const folder = `database/${choice.orm}`;
    const { connection } = choice;
    const connectionData = { connection, envName: envName(connection) };
    const moduleData = { name: name.kebab };
    const infrastructure = this.paths.resolve("src/infrastructure/database");
    const fragment = (template: string, data: Record<string, unknown>) =>
      this.templates.fragment(`${folder}/${template}`, data);
    const repositoryPath = this.paths.resolve(
      "src/modules",
      name.kebab,
      "infrastructure/repositories",
      `${name.kebab}.repositories.ts`,
    );
    const entitiesPath = this.paths.resolve(
      infrastructure,
      "connections",
      `${connection}.connections.ts`,
    );
    const list = entityLists[choice.orm];
    let entities: ScaffoldFile | undefined;
    if (list) {
      const current = (await this.files.exists(entitiesPath))
        ? await this.files.read(entitiesPath)
        : await fragment(list.template, connectionData);
      const entry = list.entry(name.pascal);
      entities = {
        path: entitiesPath,
        content: addArrayEntry(
          current,
          list.array(connection),
          entry,
          `import { ${entry} } from "../schemas/${name.kebab}.schemas.js";`,
        ),
      };
    }
    const plan: DatabasePlan = {
      imports: await fragment("module/imports.hbs", moduleData),
      decorators: await fragment("module/decorators.hbs", moduleData),
      files: [
        {
          path: repositoryPath,
          content: await fragment("module/repository.ts.hbs", { ...moduleData, connection }),
        },
      ],
      packages: JSON.parse(await fragment("packages.json.hbs", {})) as ScaffoldPackages,
      entity: {
        path: this.paths.resolve(infrastructure, "schemas", `${name.kebab}.schemas.ts`),
        content: await fragment(entityTemplates[choice.orm], moduleData),
      },
      entities,
    };
    if (choice.existing) {
      return plan;
    }
    const modulePath = this.paths.resolve(infrastructure, "database.module.ts");
    const envPath = this.paths.resolve(".env.example");
    const envLine = (await fragment("connection/env.hbs", connectionData)).trimEnd();
    const env = (await this.files.exists(envPath)) ? await this.files.read(envPath) : "";
    const app = await this.files.read(this.paths.resolve("src/app.ts"));
    return {
      ...plan,
      connection: {
        module: {
          path: modulePath,
          content: (await this.files.exists(modulePath))
            ? patchModule(
                await this.files.read(modulePath),
                await fragment("connection/imports.hbs", connectionData),
                "",
                await fragment("connection/decorators.hbs", connectionData),
                false,
              )
            : await fragment("connection/database.module.ts.hbs", connectionData),
        },
        // A second module of the same connection finds its line already there.
        env: { path: envPath, content: env.includes(envLine) ? env : `${env}${envLine}\n` },
        app: app.includes("DatabaseModule")
          ? undefined
          : {
              imports:
                'import { DatabaseModule } from "./infrastructure/database/database.module.js";',
              decorators: "@UseModule(DatabaseModule, { shared: true })",
            },
      },
    };
  }

  /** Writes the database files; every conflict was checked before the first write. */
  private async writeDatabase(plan: DatabasePlan, force: boolean): Promise<void> {
    await this.files.create(plan.entity.path, plan.entity.content, force);
    if (plan.entities) {
      await this.writeList(plan.entities, force);
    }
    const lists = [plan.connection?.module, plan.connection?.env].filter(
      (file): file is ScaffoldFile => file !== undefined,
    );
    await Promise.all(lists.map((file) => this.writeList(file, force)));
  }

  /** Creates a file, or patches it with the appended content when the project already has it. */
  private async writeList(file: ScaffoldFile, force: boolean): Promise<void> {
    if (await this.files.exists(file.path)) {
      await this.files.patch(file.path, file.content);
    } else {
      await this.files.create(file.path, file.content, force);
    }
  }
}
