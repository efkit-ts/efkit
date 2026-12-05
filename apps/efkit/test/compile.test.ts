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

describe("generated capability matrix", () => {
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
