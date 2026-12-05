import type { FileSystem } from "effect";
import { NodeServices } from "@effect/platform-node";
import { Effect } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { capabilities } from "../src/contracts/consts/capabilities.js";
import { NodeFileWriter } from "../src/infrastructure/filesystem/services/node-file-writer.service.js";
import { PackageInstaller } from "../src/infrastructure/filesystem/services/package-installer.service.js";
import { TemplateModuleScaffolder } from "../src/infrastructure/scaffolding/services/module-scaffolder.service.js";
import { DefaultTypeGenerator } from "../src/infrastructure/schemas/services/default-type-generator.service.js";
import { NodeSchemaSource } from "../src/infrastructure/schemas/services/node-schema-source.service.js";
import { PlopRenderer } from "../src/infrastructure/templates/services/plop-renderer.service.js";
import { CreateService } from "../src/modules/create/application/services/create.service.js";

const run = (
  effect: Effect.Effect<
    void,
    Error,
    ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
  >,
) => Effect.runPromise(effect.pipe(Effect.provide(NodeServices.layer)));

const root = process.cwd();
const app = resolve(root, "apps/efkit");
const entries = capabilities.flatMap((spec) =>
  (spec.adapters.length ? spec.adapters : ["default"]).map((adapter) => ({ spec, adapter })),
);

/** A smoke entry for a generated project: create the schema, insert a row, read it back, shut down. */
const smokeSources = {
  "mikro-orm": `
import { bootstrap } from "@efkit/app/host";
import { invoke } from "@efkit/core";
import { MikroOrmDatabase } from "@efkit/mikro-orm";
import { Effect } from "effect";
import { AppModule } from "./app.js";
import { People } from "./infrastructure/database/schemas/people.schemas.js";
import { PeopleRepository } from "./modules/people/infrastructure/repositories/people.repositories.js";

const app = await bootstrap(AppModule);
try {
  const database = app.get(MikroOrmDatabase.key("people"));
  await database.orm.schema.create();
  await Effect.runPromise(database.transaction((em) => em.create(People, { name: "Ada" })));
  const repository = app.get(PeopleRepository);
  const rows = await Effect.runPromise(app.provide(invoke(() => repository.list())));
  console.log(rows.map((row) => row.name).join(","));
} finally {
  await app.shutdown();
}
`,
  typeorm: `
import { bootstrap } from "@efkit/app/host";
import { invoke } from "@efkit/core";
import { dataSource } from "@efkit/typeorm";
import { Effect } from "effect";
import { AppModule } from "./app.js";
import { PeopleSchema } from "./infrastructure/database/schemas/people.schemas.js";
import { PeopleRepository } from "./modules/people/infrastructure/repositories/people.repositories.js";

const app = await bootstrap(AppModule);
try {
  // synchronize created the table when the data source initialized.
  await app.get(dataSource("people")).getRepository(PeopleSchema).save({ name: "Ada" });
  const repository = app.get(PeopleRepository);
  const rows = await Effect.runPromise(app.provide(invoke(() => repository.list())));
  console.log(rows.map((row) => row.name).join(","));
} finally {
  await app.shutdown();
}
`,
  drizzle: `
import { bootstrap } from "@efkit/app/host";
import { invoke } from "@efkit/core";
import { drizzleDatabase } from "@efkit/drizzle";
import { sql } from "drizzle-orm";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import { Effect } from "effect";
import { AppModule } from "./app.js";
import { peopleTable } from "./infrastructure/database/schemas/people.schemas.js";
import { PeopleRepository } from "./modules/people/infrastructure/repositories/people.repositories.js";

const app = await bootstrap(AppModule);
try {
  const db = app.get(drizzleDatabase<PgliteDatabase>("people"));
  await db.execute(sql\`create table people (id serial primary key, name text not null)\`);
  await db.insert(peopleTable).values({ name: "Ada" });
  const repository = app.get(PeopleRepository);
  const rows = await Effect.runPromise(app.provide(invoke(() => repository.list())));
  console.log(rows.map((row) => row.name).join(","));
} finally {
  await app.shutdown();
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
  it("compiles modules that own their settings against the built declarations", async () => {
    const temporary = await mkdtemp(join(app, ".generated-"));
    const previous = process.cwd();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      process.chdir(temporary);
      const files = new NodeFileWriter();
      const renderer = new PlopRenderer();
      const installer = new PackageInstaller();
      await new CreateService(files, renderer).run({
        name: "shared",
        cli: false,
        runtime: "node",
        packageManager: "pnpm",
        efkitSource: root,
        install: false,
        force: false,
      });
      process.chdir(join(temporary, "shared"));
      const scaffolder = new TemplateModuleScaffolder(files, renderer, installer);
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
      await mkdir("consumer");
      await writeFile("consumer/settings.ts", settingsSource);
      execFileSync("pnpm", ["exec", "effect-tsgo", "tsc", "--noEmit", "-p", "tsconfig.json"], {
        cwd: process.cwd(),
        stdio: "pipe",
      });
      execFileSync("pnpm", ["exec", "oxlint", "-c", "oxlint.config.ts", "src"], {
        cwd: process.cwd(),
        stdio: "pipe",
      });
      expect(await readFile("src/config/application.ts", "utf8")).toContain(
        'export const config = { app: { logger: { level: "Info" as const } } };',
      );
    } finally {
      process.chdir(previous);
      log.mockRestore();
      await rm(temporary, { recursive: true, force: true });
    }
    // The host augmentation reaches a consumer through the public entrypoint's emitted types.
    const types = join(root, "packages/app/dist");
    expect(await readFile(join(types, "index.d.ts"), "utf8")).toContain(
      'from "./services/application-config.js"',
    );
    expect(await readFile(join(types, "services/application-config.d.ts"), "utf8")).toContain(
      'declare module "@efkit/core" {',
    );
  }, 120_000);

  it.each(entries)(
    "compiles and lints $spec.capability/$adapter for module:add and feature:add",
    async ({ spec, adapter }) => {
      const temporary = await mkdtemp(join(app, ".generated-"));
      const previous = process.cwd();
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      try {
        process.chdir(temporary);
        const files = new NodeFileWriter();
        const renderer = new PlopRenderer();
        const installer = new PackageInstaller();
        const creator = new CreateService(files, renderer);
        const scaffolder = new TemplateModuleScaffolder(files, renderer, installer);
        for (const mode of spec.addable ? ["module", "feature"] : ["module"]) {
          process.chdir(temporary);
          await creator.run({
            name: mode,
            cli: false,
            runtime: "node",
            packageManager: "pnpm",
            efkitSource: root,
            install: false,
            force: false,
          });
          process.chdir(join(temporary, mode));
          if (mode === "feature") {
            const plain = capabilities.find((candidate) => candidate.capability === "plain")!;
            await run(
              scaffolder.addModule({
                name: "sample",
                spec: plain,
                adapter: "default",
                efkitSource: root,
                install: false,
                force: false,
              }),
            );
            await run(
              scaffolder.addFeature({
                name: "sample",
                spec,
                adapter,
                efkitSource: root,
                install: false,
                force: false,
              }),
            );
          } else {
            await run(
              scaffolder.addModule({
                name: "sample",
                spec,
                adapter,
                efkitSource: root,
                install: false,
                force: false,
              }),
            );
          }
          if (spec.capability === "client" && adapter === "grpc") {
            await mkdir("node_modules/.bin", { recursive: true });
            await symlink(
              join(app, "node_modules/.bin/proto-loader-gen-types"),
              "node_modules/.bin/proto-loader-gen-types",
            );
            await run(
              new DefaultTypeGenerator(new NodeSchemaSource(), files).generate({
                type: "protobuf",
                schema: join(root, "packages/client-grpc/test/greeter.proto"),
                force: false,
              }),
            );
          }
          execFileSync("pnpm", ["exec", "effect-tsgo", "tsc", "--noEmit", "-p", "tsconfig.json"], {
            cwd: process.cwd(),
            stdio: "pipe",
          });
          execFileSync("pnpm", ["exec", "oxlint", "-c", "oxlint.config.ts", "src"], {
            cwd: process.cwd(),
            stdio: "pipe",
          });
          if (mode === "module" && spec.capability === "messaging" && adapter === "custom") {
            execFileSync("pnpm", ["exec", "tsdown"], { cwd: process.cwd(), stdio: "pipe" });
            expect(() =>
              execFileSync("node", ["dist/index.js"], { cwd: process.cwd(), stdio: "pipe" }),
            ).toThrow("Not implemented");
          }
        }
      } finally {
        process.chdir(previous);
        log.mockRestore();
        await rm(temporary, { recursive: true, force: true });
      }
    },
    120_000,
  );

  it.each(["mikro-orm", "typeorm", "drizzle"] as const)(
    "compiles, lints and builds a module with a %s connection",
    async (orm) => {
      const temporary = await mkdtemp(join(app, ".generated-"));
      const previous = process.cwd();
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      try {
        process.chdir(temporary);
        const files = new NodeFileWriter();
        const renderer = new PlopRenderer();
        const installer = new PackageInstaller();
        await new CreateService(files, renderer).run({
          name: "database",
          cli: false,
          runtime: "node",
          packageManager: "pnpm",
          efkitSource: root,
          install: false,
          force: false,
        });
        process.chdir(join(temporary, "database"));
        const scaffolder = new TemplateModuleScaffolder(files, renderer, installer);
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
        execFileSync("pnpm", ["exec", "effect-tsgo", "tsc", "--noEmit", "-p", "tsconfig.json"], {
          stdio: "inherit",
        });
        execFileSync("pnpm", ["exec", "oxlint", "-c", "oxlint.config.ts", "src"], {
          stdio: "pipe",
        });
        execFileSync("pnpm", ["exec", "tsdown"], { stdio: "pipe" });
      } finally {
        process.chdir(previous);
        log.mockRestore();
        await rm(temporary, { recursive: true, force: true });
      }
    },
    120_000,
  );

  it("contains one specification for each capability", () => {
    expect(new Set(capabilities.map((spec) => spec.capability)).size).toBe(capabilities.length);
  });

  it("compiles a module combining Socket.IO and tRPC", async () => {
    const temporary = await mkdtemp(join(app, ".generated-"));
    const previous = process.cwd();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      process.chdir(temporary);
      const files = new NodeFileWriter();
      const renderer = new PlopRenderer();
      const installer = new PackageInstaller();
      await new CreateService(files, renderer).run({
        name: "mixed",
        cli: false,
        runtime: "node",
        packageManager: "pnpm",
        efkitSource: root,
        install: false,
        force: false,
      });
      process.chdir(join(temporary, "mixed"));
      const scaffolder = new TemplateModuleScaffolder(files, renderer, installer);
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
          adapter: "trpc",
          efkitSource: root,
          install: false,
          force: false,
        }),
      );
      execFileSync("pnpm", ["exec", "effect-tsgo", "tsc", "--noEmit", "-p", "tsconfig.json"], {
        stdio: "inherit",
      });
      execFileSync("pnpm", ["exec", "oxlint", "-c", "oxlint.config.ts", "src"], { stdio: "pipe" });
    } finally {
      process.chdir(previous);
      log.mockRestore();
      await rm(temporary, { recursive: true, force: true });
    }
  }, 120_000);

  it.skipIf(spawnSync("bun", ["--version"]).status !== 0)(
    "starts a linked Bun project and its schema CLI",
    async () => {
      const temporary = await mkdtemp(join(app, ".generated-"));
      const previous = process.cwd();
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      try {
        process.chdir(temporary);
        const files = new NodeFileWriter();
        for (const cli of [false, true]) {
          process.chdir(temporary);
          const name = cli ? "bun-cli" : "bun-app";
          await new CreateService(files, new PlopRenderer()).run({
            name,
            cli,
            runtime: "bun",
            packageManager: "pnpm",
            efkitSource: root,
            install: false,
            force: false,
          });
          process.chdir(join(temporary, name));
          execFileSync("pnpm", ["exec", "effect-tsgo", "tsc", "--noEmit"], { stdio: "pipe" });
          execFileSync("pnpm", ["exec", "tsdown"], { stdio: "pipe" });
          execFileSync("bun", ["dist/index.js", ...(cli ? ["--help"] : [])], { stdio: "pipe" });
          expect(execFileSync("bun", ["dist/cli.js", "--help"], { encoding: "utf8" })).toContain(
            "schema:generate",
          );
        }
      } finally {
        process.chdir(previous);
        log.mockRestore();
        await rm(temporary, { recursive: true, force: true });
      }
    },
    120_000,
  );

  it.each(["mikro-orm", "typeorm", "drizzle"] as const)(
    "boots a generated %s project and reads a row back through its repository",
    async (orm) => {
      const temporary = await mkdtemp(join(app, ".generated-"));
      const previous = process.cwd();
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      try {
        process.chdir(temporary);
        const files = new NodeFileWriter();
        const renderer = new PlopRenderer();
        const installer = new PackageInstaller();
        await new CreateService(files, renderer).run({
          name: "smoke",
          cli: false,
          runtime: "node",
          packageManager: "pnpm",
          efkitSource: root,
          install: false,
          force: false,
        });
        process.chdir(join(temporary, "smoke"));
        const scaffolder = new TemplateModuleScaffolder(files, renderer, installer);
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
        execFileSync("pnpm", ["exec", "effect-tsgo", "tsc", "--noEmit", "-p", "tsconfig.json"], {
          stdio: "inherit",
        });
        execFileSync("pnpm", ["exec", "oxlint", "-c", "oxlint.config.ts", "src"], {
          stdio: "pipe",
        });
        execFileSync("pnpm", ["exec", "tsdown"], { stdio: "pipe" });
        // dist/index.js only starts the application and exports nothing, so a dedicated
        // entry is built with the project's own compiler setup.
        const config = (await readFile("tsdown.config.ts", "utf8"))
          .replace(
            'entry: { index: "src/main.ts", cli: "src/cli.ts" }',
            'entry: { smoke: "src/smoke.ts" }',
          )
          .replace('outDir: "dist"', 'outDir: "dist-smoke"');
        await writeFile("tsdown.smoke.config.ts", config);
        await writeFile("src/smoke.ts", smokeSources[orm]);
        execFileSync("pnpm", ["exec", "tsdown", "--config", "tsdown.smoke.config.ts"], {
          stdio: "pipe",
        });
        const output = execFileSync("node", ["dist-smoke/smoke.js"], {
          stdio: "pipe",
          encoding: "utf8",
          env: {
            ...process.env,
            // PGlite keeps the database in memory instead of a data directory.
            ...(orm === "drizzle" ? { PEOPLE_DATABASE_URL: "memory://" } : {}),
          },
        });
        expect(output.split("\n").map((line) => line.trim())).toContain("Ada");
      } finally {
        process.chdir(previous);
        log.mockRestore();
        await rm(temporary, { recursive: true, force: true });
      }
    },
    180_000,
  );
});
