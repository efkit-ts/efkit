import { spawnSync } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { capabilities } from "../src/contracts/consts/capabilities.js";
import { PackageInstaller } from "../src/infrastructure/filesystem/services/package-installer.service.js";
import { TemplateModuleScaffolder } from "../src/infrastructure/scaffolding/services/module-scaffolder.service.js";
import { CreateService } from "../src/modules/create/application/services/create.service.js";
import { compileProject } from "./support/compile-project.js";
import { fileWriter } from "./support/file-writer.js";
import { pathResolver } from "./support/path-resolver.js";
import { templateRenderer } from "./support/template-renderer.js";

const { root, run, generatedRoot, runCommand } = compileProject;

/** A smoke entry for a generated project: create the schema, insert a row, read it back, shut down. */
const smokeSources = {
  "mikro-orm": `
import { invoke } from "@efkit/core";
import type { ModuleContext } from "@efkit/core";
import { MikroOrmDatabase } from "@efkit/mikro-orm";
import { Effect, FileSystem } from "effect";
import { People } from "./infrastructure/database/schemas/people.schemas.js";
import { PeopleRepository } from "./modules/people/infrastructure/repositories/people.repositories.js";

export function executeSmoke(module: ModuleContext) {
  return Effect.gen(function* () {
    const database = module.get(MikroOrmDatabase.key("people"));
    yield* Effect.tryPromise({ try: () => database.orm.schema.create(), catch: error => error });
    yield* database.transaction((em) => em.create(People, { name: "Ada" }));
    const repository = module.get(PeopleRepository);
    const rows = yield* invoke(() => repository.list());
    console.log(rows.map((row) => row.name).join(","));
  });
}
`,
  typeorm: `
import { invoke } from "@efkit/core";
import type { ModuleContext } from "@efkit/core";
import { dataSource } from "@efkit/typeorm";
import { Effect, FileSystem } from "effect";
import { PeopleSchema } from "./infrastructure/database/schemas/people.schemas.js";
import { PeopleRepository } from "./modules/people/infrastructure/repositories/people.repositories.js";

export function executeSmoke(module: ModuleContext) {
  return Effect.gen(function* () {
    // synchronize created the table when the data source initialized.
    yield* Effect.tryPromise({ try: () => module.get(dataSource("people")).getRepository(PeopleSchema).save({ name: "Ada" }), catch: error => error });
    const repository = module.get(PeopleRepository);
    const rows = yield* invoke(() => repository.list());
    console.log(rows.map((row) => row.name).join(","));
  });
}
`,
  drizzle: `
import { invoke } from "@efkit/core";
import type { ModuleContext } from "@efkit/core";
import { drizzleDatabase } from "@efkit/drizzle";
import { sql } from "drizzle-orm";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import { Effect, FileSystem } from "effect";
import { peopleTable } from "./infrastructure/database/schemas/people.schemas.js";
import { PeopleRepository } from "./modules/people/infrastructure/repositories/people.repositories.js";

export function executeSmoke(module: ModuleContext) {
  return Effect.gen(function* () {
    const db = module.get(drizzleDatabase<PgliteDatabase>("people"));
    yield* Effect.tryPromise({ try: () => db.execute(sql\`create table people (id serial primary key, name text not null)\`), catch: error => error });
    yield* Effect.tryPromise({ try: () => db.insert(peopleTable).values({ name: "Ada" }), catch: error => error });
    const repository = module.get(PeopleRepository);
    const rows = yield* invoke(() => repository.list());
    console.log(rows.map((row) => row.name).join(","));
  });
}
`,
} as const;

/** A consumer of the built declarations: typed settings for modules that own their values. */
const settingsSource = `
import { createApplication } from "@efkit/app";
import { AppModule } from "../src/app.js";

const programs = [
  createApplication(AppModule, {
    app: {
      name: "shared",
      logger: { level: "None" },
      cli: { enable: false },
      timezone: "Asia/Bangkok",
      locale: "en-US",
    },
    events: { timeout: "30 seconds" },
    "@app/orders": { "tasks-bullmq": { connection: { host: "redis", port: 6379 } } },
    "@app/billing": { "tasks-bullmq": { connection: { port: 6380 } } },
    "@app/users": {
      "client-fetch": { baseUrl: "http://api.local" },
      "messaging-socketio": { port: 4000 },
    },
  }),
  // @ts-expect-error A module reads only the sections it declares.
  createApplication(AppModule, { "@app/orders": { "client-fetch": {} } }),
  // @ts-expect-error An undeclared module key is unknown.
  createApplication(AppModule, { "@app/unknown": {} }),
  // @ts-expect-error @efkit/events takes a Duration input.
  createApplication(AppModule, { events: { timeout: true } }),
  // @ts-expect-error app.timezone is a string without importing @efkit/tasks.
  createApplication(AppModule, { app: { timezone: 7 } }),
  // @ts-expect-error app.locale is a string.
  createApplication(AppModule, { app: { locale: ["en"] } }),
  // @ts-expect-error The CLI flag is app.cli.enable.
  createApplication(AppModule, { app: { cli: true } }),
  // @ts-expect-error Registration options belong to @UseModule.
  createApplication(AppModule, { module: {} }),
];
void programs;
`;

describe("generated capability matrix", () => {
  beforeAll(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
  });
  afterAll(() => {
    vi.restoreAllMocks();
  });

  it("compiles modules that own their settings against the built declarations", async () => {
    const temporary = await generatedRoot();
    try {
      const files = fileWriter();
      const renderer = templateRenderer();
      const installer = new PackageInstaller();
      await new CreateService(files, pathResolver(temporary), renderer).run({
        name: "shared",
        cli: false,
        runtime: "node",
        packageManager: "pnpm",
        efkitSource: root,
        install: false,
        force: false,
      });
      const project = join(temporary, "shared");
      const scaffolder = new TemplateModuleScaffolder(
        files,
        pathResolver(project),
        renderer,
        installer,
      );
      const spec = (capability: string, adapter: string) =>
        capabilities.find(
          (candidate) =>
            candidate.capability === capability && candidate.adapters.includes(adapter),
        )!;
      const input = (name: string, capability: string, adapter: string) => ({
        name,
        spec: spec(capability, adapter),
        adapter,
        efkitSource: root,
        install: false,
        force: false,
      });
      await run(
        scaffolder.addModule({
          ...input("users", "plain", "default"),
          spec: capabilities.find((candidate) => candidate.capability === "plain")!,
        }),
      );
      for (const [name, capability, adapter] of [
        ["orders", "tasks", "bullmq"],
        ["billing", "tasks", "bullmq"],
      ] as const) {
        await run(scaffolder.addModule(input(name, capability, adapter)));
      }
      await run(scaffolder.addFeature(input("users", "client", "fetch")));
      await run(scaffolder.addFeature(input("users", "messaging", "socketio")));
      // Outside `src`, so the application's location rules do not apply to a type-only consumer.
      await mkdir(join(project, "consumer"));
      await writeFile(join(project, "consumer/settings.ts"), settingsSource);
      await runCommand("pnpm", ["exec", "effect-tsgo", "tsc", "--noEmit", "-p", "tsconfig.json"], {
        cwd: project,
      });
      await runCommand("pnpm", ["exec", "oxlint", "-c", "oxlint.config.ts", "src"], {
        cwd: project,
      });
      expect(await readFile(join(project, "src/config/application.ts"), "utf8")).toContain(
        'export const config = { app: { logger: { level: "Info" as const } } };',
      );
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
    // The host augmentation reaches a consumer through the public entrypoint's emitted types.
    const types = join(root, "packages/core/app/dist");
    expect(await readFile(join(types, "index.d.ts"), "utf8")).toContain(
      'from "./services/application-config.js"',
    );
    expect(await readFile(join(types, "services/application-config.d.ts"), "utf8")).toContain(
      'declare module "@efkit/core" {',
    );
  }, 120_000);

  it.each(["mikro-orm", "typeorm", "drizzle"] as const)(
    "compiles, lints and builds a module with a %s connection",
    async (orm) => {
      const temporary = await generatedRoot();
      try {
        const files = fileWriter();
        const renderer = templateRenderer();
        const installer = new PackageInstaller();
        await new CreateService(files, pathResolver(temporary), renderer).run({
          name: "database",
          cli: false,
          runtime: "node",
          packageManager: "pnpm",
          efkitSource: root,
          install: false,
          force: false,
        });
        const project = join(temporary, "database");
        const scaffolder = new TemplateModuleScaffolder(
          files,
          pathResolver(project),
          renderer,
          installer,
        );
        const plain = capabilities.find((spec) => spec.capability === "plain")!;
        await run(
          scaffolder.addModule({
            name: "people",
            spec: plain,
            adapter: "default",
            efkitSource: root,
            install: false,
            force: false,
            database: { orm, connection: "people", existing: false },
          }),
        );
        await runCommand(
          "pnpm",
          ["exec", "effect-tsgo", "tsc", "--noEmit", "-p", "tsconfig.json"],
          {
            cwd: project,
          },
        );
        await runCommand("pnpm", ["exec", "oxlint", "-c", "oxlint.config.ts", "src"], {
          cwd: project,
        });
        await runCommand("pnpm", ["exec", "tsdown"], { cwd: project });
      } finally {
        await rm(temporary, { recursive: true, force: true });
      }
    },
    120_000,
  );

  it("contains one specification for each capability", () => {
    expect(new Set(capabilities.map((spec) => spec.capability)).size).toBe(capabilities.length);
  });

  it.each(["trpc", "jsonrpc"])(
    "compiles a module combining Socket.IO and %s",
    async (adapter) => {
      const temporary = await generatedRoot();
      try {
        const files = fileWriter();
        const renderer = templateRenderer();
        const installer = new PackageInstaller();
        await new CreateService(files, pathResolver(temporary), renderer).run({
          name: "mixed",
          cli: false,
          runtime: "node",
          packageManager: "pnpm",
          efkitSource: root,
          install: false,
          force: false,
        });
        const project = join(temporary, "mixed");
        const scaffolder = new TemplateModuleScaffolder(
          files,
          pathResolver(project),
          renderer,
          installer,
        );
        const messaging = capabilities.find((spec) => spec.capability === "messaging")!;
        const rpc = capabilities.find((spec) => spec.capability === "rpc")!;
        await run(
          scaffolder.addModule({
            name: "sample",
            spec: messaging,
            adapter: "socketio",
            efkitSource: root,
            install: false,
            force: false,
          }),
        );
        await run(
          scaffolder.addFeature({
            name: "sample",
            spec: rpc,
            adapter,
            efkitSource: root,
            install: false,
            force: false,
          }),
        );
        await runCommand(
          "pnpm",
          ["exec", "effect-tsgo", "tsc", "--noEmit", "-p", "tsconfig.json"],
          {
            cwd: project,
          },
        );
        await runCommand("pnpm", ["exec", "oxlint", "-c", "oxlint.config.ts", "src"], {
          cwd: project,
        });
      } finally {
        await rm(temporary, { recursive: true, force: true });
      }
    },
    120_000,
  );

  it.skipIf(spawnSync("bun", ["--version"]).status !== 0)(
    "starts a linked Bun project and its schema CLI",
    async () => {
      const temporary = await generatedRoot();
      try {
        const files = fileWriter();
        for (const cli of [false, true]) {
          const name = cli ? "bun-cli" : "bun-app";
          await new CreateService(files, pathResolver(temporary), templateRenderer()).run({
            name,
            cli,
            runtime: "bun",
            packageManager: "pnpm",
            efkitSource: root,
            install: false,
            force: false,
          });
          const project = join(temporary, name);
          await runCommand("pnpm", ["exec", "effect-tsgo", "tsc", "--noEmit"], {
            cwd: project,
          });
          await runCommand("pnpm", ["exec", "tsdown"], { cwd: project });
          await runCommand("bun", ["dist/index.js", ...(cli ? ["--help"] : [])], {
            cwd: project,
          });
          expect(
            (await runCommand("bun", ["dist/cli.js", "--help"], { cwd: project, encoding: "utf8" }))
              .stdout,
          ).toContain("schema:generate");
        }
      } finally {
        await rm(temporary, { recursive: true, force: true });
      }
    },
    120_000,
  );

  it.each(["mikro-orm", "typeorm", "drizzle"] as const)(
    "boots a generated %s project and reads a row back through its repository",
    async (orm) => {
      const temporary = await generatedRoot();
      try {
        const files = fileWriter();
        const renderer = templateRenderer();
        const installer = new PackageInstaller();
        await new CreateService(files, pathResolver(temporary), renderer).run({
          name: "smoke",
          cli: false,
          runtime: "node",
          packageManager: "pnpm",
          efkitSource: root,
          install: false,
          force: false,
        });
        const project = join(temporary, "smoke");
        const scaffolder = new TemplateModuleScaffolder(
          files,
          pathResolver(project),
          renderer,
          installer,
        );
        const plain = capabilities.find((spec) => spec.capability === "plain")!;
        await run(
          scaffolder.addModule({
            name: "people",
            spec: plain,
            adapter: "default",
            efkitSource: root,
            install: false,
            force: false,
            database: { orm, connection: "people", existing: false },
          }),
        );
        await runCommand(
          "pnpm",
          ["exec", "effect-tsgo", "tsc", "--noEmit", "-p", "tsconfig.json"],
          {
            cwd: project,
          },
        );
        await runCommand("pnpm", ["exec", "oxlint", "-c", "oxlint.config.ts", "src"], {
          cwd: project,
        });
        await runCommand("pnpm", ["exec", "tsdown"], { cwd: project });
        // dist/index.js only starts the application and exports nothing, so a dedicated
        // entry is built with the project's own compiler setup.
        const config = (await readFile(join(project, "tsdown.config.ts"), "utf8"))
          .replace(
            'entry: { index: "src/main.ts", cli: "src/cli.ts" }',
            'entry: { smoke: "src/smoke.ts" }',
          )
          .replace('outDir: "dist"', 'outDir: "dist-smoke"');
        await writeFile(join(project, "tsdown.smoke.config.ts"), config);
        const modulePath = join(project, "src/modules/people/people.module.ts");
        const peopleModule = await readFile(modulePath, "utf8");
        expect(peopleModule).toContain("export class PeopleModule {}");
        await writeFile(
          modulePath,
          `import { executeSmoke } from "../../smoke-action.js";\n${peopleModule}`.replace(
            "export class PeopleModule {}",
            'export class PeopleModule { onApplicationExecute(module: import("@efkit/core").ModuleContext) { return executeSmoke(module); } }',
          ),
        );
        await writeFile(join(project, "src/smoke-action.ts"), smokeSources[orm]);
        await writeFile(
          join(project, "src/smoke.ts"),
          'import { createApplication } from "@efkit/app";\nimport { Effect, FileSystem } from "effect";\nimport { AppModule } from "./app.js";\nawait Effect.runPromise(createApplication(AppModule));\n',
        );
        await runCommand("pnpm", ["exec", "tsdown", "--config", "tsdown.smoke.config.ts"], {
          cwd: project,
        });
        const { stdout: output } = await runCommand("node", ["dist-smoke/smoke.js"], {
          cwd: project,
          encoding: "utf8",
          env: {
            ...process.env,
            // PGlite keeps the database in memory instead of a data directory.
            ...(orm === "drizzle" ? { PEOPLE_DATABASE_URL: "memory://" } : {}),
          },
        });
        expect(output.split("\n").map((line) => line.trim())).toContain("Ada");
      } finally {
        await rm(temporary, { recursive: true, force: true });
      }
    },
    180_000,
  );
});
