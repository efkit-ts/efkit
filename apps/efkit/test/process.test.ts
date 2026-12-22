import type { CommandContext, CommandPayload } from "@efkit/cli";
import type { ModuleContext } from "@efkit/core";
import { createApplication } from "@efkit/app";
import { CliInvocation, Command, Optional, Switch, UseCli } from "@efkit/cli";
import { Module, serviceKey, UseLayer } from "@efkit/core";
import { Payload } from "@efkit/schema/cli";
import { Effect, Fiber, PlatformError, Schema } from "effect";
import { once } from "node:events";
import { existsSync, fstatSync } from "node:fs";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { createServer as createSocket } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { platformServices, type PlatformServices } from "#test-platform";
import { CapabilitySelector } from "../src/contracts/abstracts/capability-selector.abstract.js";
import { ConnectionCatalog } from "../src/contracts/abstracts/connection-catalog.abstract.js";
import { Installer } from "../src/contracts/abstracts/installer.abstract.js";
import { ModuleScaffolder } from "../src/contracts/abstracts/module-scaffolder.abstract.js";
import { Prompter } from "../src/contracts/abstracts/prompter.abstract.js";
import { commandErrorHandler } from "../src/infrastructure/errors/handlers/command-error.handlers.js";
import { InstallFailed } from "../src/infrastructure/filesystem/errors/install-failed.errors.js";
import { PackageInstaller } from "../src/infrastructure/filesystem/services/package-installer.service.js";
import { TerminalCapabilitySelector } from "../src/infrastructure/prompts/services/capability-selector.service.js";
import { TerminalPrompter } from "../src/infrastructure/prompts/services/choose.service.js";
import { SourceConnectionCatalog } from "../src/infrastructure/scaffolding/services/connection-catalog.service.js";
import { TemplateModuleScaffolder } from "../src/infrastructure/scaffolding/services/module-scaffolder.service.js";
import { ProtobufGenerationFailed } from "../src/infrastructure/schemas/errors/protobuf-generation-failed.errors.js";
import { DefaultTypeGenerator } from "../src/infrastructure/schemas/services/default-type-generator.service.js";
import { CreateService } from "../src/modules/create/application/services/create.service.js";
import { CreateHandler } from "../src/modules/create/presentation/handlers/create.handlers.js";
import { FeatureAddHandler } from "../src/modules/feature-add/presentation/handlers/feature-add.handlers.js";
import { ModuleAddHandler } from "../src/modules/module-add/presentation/handlers/module-add.handlers.js";
import { ResolveDatabaseOptions } from "../src/modules/module-add/presentation/handlers/resolve-database-options.handlers.js";
import { ResolveModuleOptions } from "../src/modules/module-add/presentation/handlers/resolve-module-options.handlers.js";
import { ScaffoldModule } from "../src/modules/module-add/presentation/handlers/scaffold-module.handlers.js";
import { fileWriter } from "./support/file-writer.js";
import { pathResolver } from "./support/path-resolver.js";
import { platformPath } from "./support/platform-path.js";
import { schemaSource } from "./support/schema-source.js";
import { templateRenderer } from "./support/template-renderer.js";
const fixture = join(process.cwd(), "apps/efkit/test/fixtures/process/child.mjs");
const proto = 'syntax = "proto3";\n';
const halfMiB = (1024 * 1024) / 2;

const settle = <A, E>(effect: Effect.Effect<A, E, PlatformServices>) =>
  Effect.runPromise(Effect.provide(effect, platformServices()));
const failure = <A, E>(effect: Effect.Effect<A, E, PlatformServices>): Promise<E> =>
  settle(Effect.flip(effect));
const descriptors = () =>
  [0, 1, 2].map((fd) => {
    const { dev, ino } = fstatSync(fd);
    return `${dev}:${ino}`;
  });
const isRunning = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

interface Report {
  argv: string[];
  cwd: string;
  pid: number;
  fds: string[];
  marker: string | undefined;
}

const protoLoaderScript = (directory: string) =>
  join(directory, "node_modules/@grpc/proto-loader/build/bin/proto-loader-gen-types.js");

async function workspace() {
  const directory = await mkdtemp(join(tmpdir(), "efkit-process-"));
  await mkdir(dirname(protoLoaderScript(directory)), { recursive: true });
  return directory;
}

async function use(mode: string, directory: string, executable?: string) {
  process.env.EFKIT_FIXTURE_MODE = mode;
  process.env.EFKIT_FIXTURE_REPORT = join(directory, "report.json");
  if (executable) {
    await copyFile(fixture, executable);
    await chmod(executable, 0o755);
  } else {
    const script = protoLoaderScript(directory);
    if (!existsSync(script)) {
      await symlink(fixture, script);
    }
  }
}

const report = async (directory: string) =>
  JSON.parse(await readFile(join(directory, "report.json"), "utf8")) as Report;

const scratchOf = async (directory: string) => dirname((await report(directory)).argv.at(-2)!);

let generator: DefaultTypeGenerator;

const fields = {
  type: Schema.String,
  schema: Schema.String,
  header: Optional(Schema.String),
  out: Optional(Schema.String),
  force: Switch,
};

@Command({ command: "type:generate" })
@Payload(fields)
class Generate {
  handle(context: CommandContext<CommandPayload<typeof fields>>) {
    return generator.generate(context.payload);
  }
}

@Module()
@UseCli({ handlers: [Generate], errorHandlers: [commandErrorHandler()] })
class CliRoot {}

interface CommandHandler {
  handle(context: CommandContext): Effect.Effect<unknown, unknown, PlatformServices>;
}

afterEach(() => {
  for (const name of [
    "EFKIT_FIXTURE_MODE",
    "EFKIT_FIXTURE_REPORT",
    "EFKIT_FIXTURE_SOCKET",
    "EFKIT_FIXTURE_MARKER",
  ]) {
    delete process.env[name];
  }
});

describe("scoped child processes", () => {
  it("installs with literal argv, inherited stdio and environment in the project directory", async () => {
    const directory = await workspace();
    const manager = join(directory, "tools", "fake pnpm;echo nope");
    try {
      await mkdir(dirname(manager), { recursive: true });
      await use("argv", directory, manager);
      process.env.EFKIT_FIXTURE_MARKER = "inherited";
      await settle(new PackageInstaller().install(manager, directory));
      const result = await report(directory);
      expect(result.argv).toEqual(["install"]);
      expect(result.cwd).toBe(await realpath(directory));
      expect(result.fds).toEqual(descriptors());
      expect(result.marker).toBe("inherited");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }, 30_000);

  it("distinguishes nonzero and signalled exits from launch failures", async () => {
    const directory = await workspace();
    const manager = join(directory, "fake-pnpm");
    try {
      await use("exit", directory, manager);
      const exited = await failure(new PackageInstaller().install(manager, directory));
      expect(exited).toBeInstanceOf(InstallFailed);
      expect(exited).toMatchObject({
        command: `${manager} install`,
        reason: { _tag: "Exited", code: 3 },
      });
      expect(exited.message).toBe(`${manager} install failed (3)`);
      await use("signal", directory, manager);
      const signalled = await failure(new PackageInstaller().install(manager, directory));
      expect(signalled).toMatchObject({ reason: { _tag: "Signaled", signal: "SIGTERM" } });
      expect(signalled.message).toBe(`${manager} install failed (SIGTERM)`);
      const missing = await failure(
        new PackageInstaller().install(join(directory, "missing"), directory),
      );
      expect(PlatformError.isPlatformError(missing)).toBe(true);
      expect(missing).toMatchObject({
        reason: { _tag: "NotFound", module: "ChildProcess", method: "spawn" },
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }, 30_000);

  it("reports nonzero exits with stderr and rejects output beyond 1 MiB per stream", async () => {
    const directory = await workspace();
    const schema = join(directory, "schema.proto");
    const previous = process.cwd();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      process.chdir(directory);
      await writeFile(schema, proto);
      const generator = new DefaultTypeGenerator(schemaSource(), fileWriter(), platformPath());
      const generate = (force: boolean) => generator.generate({ type: "protobuf", schema, force });
      await use("gen-invalid", directory);
      const invalid = await failure(generate(false));
      expect(invalid).toBeInstanceOf(ProtobufGenerationFailed);
      expect(invalid).toMatchObject({
        schema,
        reason: { _tag: "Exited", code: 1, stderr: `invalid: ${proto}` },
      });
      expect(invalid.message).toBe(`${schema} is not valid protobuf: invalid: ${proto}`.trimEnd());
      expect(existsSync(await scratchOf(directory))).toBe(false);
      await use("gen-flood", directory);
      const flooded = await failure(generate(false));
      expect(flooded).toMatchObject({ reason: { _tag: "Exited", code: 1 } });
      const { stderr } = (flooded as ProtobufGenerationFailed).reason as {
        stderr: string;
      };
      // Half a MiB per stream keeps draining while the exit status is awaited.
      expect(stderr).toHaveLength(halfMiB + "invalid\n".length);
      expect(stderr.startsWith("e".repeat(1024))).toBe(true);
      expect(stderr.endsWith("invalid\n")).toBe(true);
      await use("gen-exact", directory);
      await settle(generate(false));
      expect(await readFile("src/generated/grpc/thing.ts", "utf8")).toContain("Thing");
      for (const [mode, stream] of [
        ["gen-stdout", "stdout"],
        ["gen-stderr", "stderr"],
      ] as const) {
        await use(mode, directory);
        const limited = await failure(generate(true));
        expect(limited).toMatchObject({ reason: { _tag: "OutputLimit", stream } });
        expect(limited.message).toBe(
          `${schema} is not valid protobuf: ${stream} maxBuffer length exceeded`,
        );
        expect(existsSync(await scratchOf(directory))).toBe(false);
      }
    } finally {
      process.chdir(previous);
      log.mockRestore();
      await rm(directory, { recursive: true, force: true });
    }
  }, 60_000);

  it("distinguishes a missing protobuf script from one that fails under the runtime", async () => {
    const directory = await workspace();
    const schema = join(directory, "schema.proto");
    const previous = process.cwd();
    try {
      process.chdir(directory);
      await writeFile(schema, proto);
      const generator = new DefaultTypeGenerator(schemaSource(), fileWriter(), platformPath());
      const generate = () => generator.generate({ type: "protobuf", schema, force: false });
      expect(await failure(generate())).toMatchObject({
        message: "install @grpc/proto-loader in the project",
      });
      await writeFile(protoLoaderScript(directory), 'throw new Error("generator exploded");\n');
      const broken = await failure(generate());
      expect(broken).toBeInstanceOf(ProtobufGenerationFailed);
      expect(broken).toMatchObject({
        reason: { _tag: "Exited", code: 1, stderr: expect.stringContaining("generator exploded") },
      });
    } finally {
      process.chdir(previous);
      await rm(directory, { recursive: true, force: true });
    }
  }, 30_000);

  it("downloads HTTP schemas into scratch and keeps the layout and --force checks", async () => {
    const directory = await workspace();
    const schema = join(directory, "schema.proto");
    const previous = process.cwd();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const server = createServer((_request, response) => response.end(proto));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected TCP address");
    }
    const remote = `http://127.0.0.1:${address.port}/schema.proto`;
    try {
      process.chdir(directory);
      await writeFile(schema, proto);
      const generator = new DefaultTypeGenerator(schemaSource(), fileWriter(), platformPath());
      const generate = (source: string, force: boolean) =>
        generator.generate({ type: "protobuf", schema: source, force });
      await use("gen-ok", directory);
      await settle(generate(remote, false));
      expect(await readFile("src/generated/grpc/index.ts", "utf8")).toBe(proto);
      expect(await readFile("src/generated/grpc/pkg/v1/thing.ts", "utf8")).toContain("Thing");
      expect(existsSync("src/generated/grpc/link.ts")).toBe(false);
      const { argv } = await report(directory);
      expect(argv.slice(0, 2)).toEqual(["--grpcLib=@grpc/grpc-js", "--outDir"]);
      expect(argv.at(-1)).toMatch(/efkit-proto-[^/]+\/download\.proto$/);
      expect(existsSync(dirname(argv.at(-1)!))).toBe(false);
      expect(await failure(generate(remote, false))).toMatchObject({
        message: expect.stringContaining("File already exists:"),
      });
      await settle(generate(remote, true));
      await use("gen-empty", directory);
      expect(await failure(generate(schema, false))).toMatchObject({
        message: "No protobuf types generated from schema.proto",
      });
    } finally {
      process.chdir(previous);
      log.mockRestore();
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      await rm(directory, { recursive: true, force: true });
    }
  }, 30_000);

  it("installs exactly once and only on request from the create, module:add and feature:add commands", async () => {
    const directory = await workspace();
    const previous = process.cwd();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      process.chdir(directory);
      const installer = new FakeInstaller();
      const files = fileWriter();
      const prompter = new TerminalPrompter();
      const create = new CreateHandler();
      const createService = new CreateService(files, pathResolver(), templateRenderer());
      const scaffolder = new TemplateModuleScaffolder(
        files,
        pathResolver(),
        templateRenderer(),
        installer,
      );
      const selector = new TerminalCapabilitySelector(prompter);
      const catalog = new SourceConnectionCatalog(files, pathResolver());
      const dispatch = (handler: CommandHandler, payload: unknown) =>
        handler
          .handle({ payload } as CommandContext)
          .pipe(
            Effect.provideService(serviceKey(CreateService), createService),
            Effect.provideService(serviceKey(Prompter), prompter),
            Effect.provideService(serviceKey(Installer), installer),
            Effect.provideService(serviceKey(ModuleScaffolder), scaffolder),
            Effect.provideService(serviceKey(CapabilitySelector), selector),
            Effect.provideService(serviceKey(ConnectionCatalog), catalog),
          );
      const invoke = (handler: CommandHandler, payload: unknown) =>
        settle(dispatch(handler, payload));
      const project = (name: string, install: boolean) =>
        invoke(create, {
          name,
          cli: false,
          runtime: "node",
          "package-manager": "pnpm",
          install,
          force: false,
        });
      await project("plain", false);
      expect(installer.calls).toEqual([]);
      expect(log).toHaveBeenCalledWith("run: pnpm install");
      await project("installed", true);
      const installed = join(await realpath(directory), "installed");
      expect(installer.calls).toEqual([["pnpm", installed]]);
      process.chdir(join(directory, "plain"));
      @Module()
      @UseLayer(ResolveModuleOptions)
      @UseLayer(ResolveDatabaseOptions)
      @UseLayer(ScaffoldModule)
      @UseLayer(ModuleAddHandler)
      class ModuleAddRoot {
        onApplicationExecute(module: ModuleContext) {
          return dispatch(module.get(ModuleAddHandler) as CommandHandler, {
            name: "user",
            capability: "plain",
            install: true,
            force: false,
          }).pipe(Effect.provide(platformServices()));
        }
      }
      await settle(createApplication(ModuleAddRoot, { app: { logger: { level: "None" } } }));
      expect(installer.calls).toEqual([
        ["pnpm", installed],
        ["pnpm", process.cwd()],
      ]);
      const feature = (feature: string, install: boolean) =>
        invoke(new FeatureAddHandler(), {
          feature,
          module: "user",
          install,
        });
      await feature("http", false);
      expect(installer.calls).toHaveLength(2);
      await feature("events", true);
      expect(installer.calls).toHaveLength(3);
      process.chdir(directory);
      await expect(project("plain", true)).rejects.toThrow("not empty");
      expect(installer.calls).toHaveLength(3);
    } finally {
      process.chdir(previous);
      log.mockRestore();
      await rm(directory, { recursive: true, force: true });
    }
  }, 60_000);

  it("runs and cancels protobuf generation through a CLI invocation", async () => {
    const directory = await workspace();
    const schema = join(directory, "schema.proto");
    const socket = join(directory, "ready.sock");
    const previous = process.cwd();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const server = createSocket((connection) => connection.end());
    const cli = (...args: string[]) =>
      createApplication(CliRoot, { app: { logger: { level: "None" } } }).pipe(
        Effect.provideService(CliInvocation, { name: "test", version: "1.0.0", args }),
        Effect.provide(platformServices()),
      );
    try {
      process.chdir(directory);
      await writeFile(schema, proto);
      generator = new DefaultTypeGenerator(schemaSource(), fileWriter(), platformPath());
      await use("gen-ok", directory);
      await Effect.runPromise(cli("type:generate", "--type=protobuf", "--schema", schema));
      expect(await readFile("src/generated/grpc/index.ts", "utf8")).toBe(proto);
      await use("gen-invalid", directory);
      await expect(
        Effect.runPromise(cli("type:generate", "--type=protobuf", "--schema", schema)),
      ).rejects.toThrow("is not valid protobuf");
      expect(error).toHaveBeenLastCalledWith(
        `${schema} is not valid protobuf: invalid: ${proto}`.trimEnd(),
      );
      await use("gen-ready", directory);
      server.listen(socket);
      await once(server, "listening");
      process.env.EFKIT_FIXTURE_SOCKET = socket;
      const invocation = Effect.runFork(
        cli("type:generate", "--type=protobuf", "--schema", schema),
      );
      await once(server, "connection");
      const { argv, pid } = await report(directory);
      const scratch = dirname(argv.at(-2)!);
      expect(existsSync(scratch)).toBe(true);
      const atSettle = Effect.runPromise(Fiber.interrupt(invocation)).then(() => ({
        child: isRunning(pid),
        scratch: existsSync(scratch),
      }));
      expect(await atSettle).toEqual({ child: false, scratch: false });
    } finally {
      process.chdir(previous);
      error.mockRestore();
      server.close();
      await rm(directory, { recursive: true, force: true });
    }
  }, 60_000);
});

class FakeInstaller extends Installer {
  readonly calls: Array<[string, string]> = [];

  install(manager: string, directory: string) {
    return Effect.sync(() => {
      this.calls.push([manager, directory]);
    });
  }
}
