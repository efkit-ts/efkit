import type { FileSystem } from "effect";
import { NodeServices } from "@effect/platform-node";
import { Effect } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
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
});
