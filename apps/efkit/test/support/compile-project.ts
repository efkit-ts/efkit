import { NodeServices } from "@effect/platform-node";
import { Effect, FileSystem } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { execFile, execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import { expect } from "vitest";
import { capabilities } from "../../src/contracts/consts/capabilities.js";
import { PackageInstaller } from "../../src/infrastructure/filesystem/services/package-installer.service.js";
import { TemplateModuleScaffolder } from "../../src/infrastructure/scaffolding/services/module-scaffolder.service.js";
import { DefaultTypeGenerator } from "../../src/infrastructure/schemas/services/default-type-generator.service.js";
import { CreateService } from "../../src/modules/create/application/services/create.service.js";
import { fileWriter } from "./file-writer.js";
import { pathResolver } from "./path-resolver.js";
import { platformPath } from "./platform-path.js";
import { schemaSource } from "./schema-source.js";
import { templateRenderer } from "./template-renderer.js";

const root = process.cwd();
const app = resolve(root, "apps/efkit");

const run = (
  effect: Effect.Effect<
    void,
    Error,
    ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
  >,
) => Effect.runPromise(effect.pipe(Effect.provide(NodeServices.layer)));

// Fixtures sit in an ignored directory so interrupted runs leave no untracked files. Their own
// repository root keeps Oxlint from applying this repository's ignore rules to their sources.
const generatedRoot = async () => {
  const directory = await mkdtemp(join(app, "generated-"));
  execFileSync("git", ["init", "--quiet"], { cwd: directory });
  return directory;
};

type CommandOptions = NonNullable<Parameters<typeof execFile>[2]>;
const runCommand = (command: string, args: readonly string[], options: CommandOptions = {}) =>
  new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    execFile(command, args, options, (error, stdout, stderr) => {
      if (error) {
        reject(
          new Error(
            [error.message, String(stdout ?? ""), String(stderr ?? "")].filter(Boolean).join("\n"),
          ),
        );
        return;
      }
      resolve({ stdout: String(stdout ?? ""), stderr: String(stderr ?? "") });
    });
  });

const entries = capabilities.flatMap((spec) =>
  (spec.adapters.length ? spec.adapters : ["default"]).map((adapter) => ({ spec, adapter })),
);

const runCapability = async ({ spec, adapter }: (typeof entries)[number]) => {
  const temporary = await generatedRoot();
  try {
    const files = fileWriter();
    const renderer = templateRenderer();
    const installer = new PackageInstaller();
    const creator = new CreateService(files, pathResolver(temporary), renderer);
    for (const mode of spec.addable ? ["module", "feature"] : ["module"]) {
      await creator.run({
        name: mode,
        cli: false,
        runtime: "node",
        packageManager: "pnpm",
        efkitSource: root,
        install: false,
        force: false,
      });
      const project = join(temporary, mode);
      const scaffolder = new TemplateModuleScaffolder(
        files,
        pathResolver(project),
        renderer,
        installer,
      );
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
        await mkdir(join(project, "node_modules/.bin"), { recursive: true });
        await symlink(
          join(app, "node_modules/.bin/proto-loader-gen-types"),
          join(project, "node_modules/.bin/proto-loader-gen-types"),
        );
        await run(
          new DefaultTypeGenerator(schemaSource(), files, platformPath(project)).generate({
            type: "protobuf",
            schema: join(root, "packages/extensions/client-grpc/test/greeter.proto"),
            force: false,
          }),
        );
      }
      await runCommand("pnpm", ["exec", "effect-tsgo", "tsc", "--noEmit", "-p", "tsconfig.json"], {
        cwd: project,
      });
      await runCommand("pnpm", ["exec", "oxlint", "-c", "oxlint.config.ts", "src"], {
        cwd: project,
      });
      if (mode === "module" && spec.capability === "messaging" && adapter === "custom") {
        await runCommand("pnpm", ["exec", "tsdown"], { cwd: project });
        await expect(runCommand("node", ["dist/index.js"], { cwd: project })).rejects.toThrow(
          "Not implemented",
        );
      }
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
};

export const compileProject = {
  root,
  app,
  run,
  generatedRoot,
  runCommand,
  groups: [entries.slice(0, 8), entries.slice(8, 16), entries.slice(16)],
  runCapability,
};
