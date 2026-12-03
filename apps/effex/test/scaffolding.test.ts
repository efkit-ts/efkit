import { NodeServices } from "@effect/platform-node";
import { Effect } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { capabilities } from "../src/contracts/consts/capabilities.js";
import { versions } from "../src/contracts/consts/versions.js";
import { NodeFileWriter } from "../src/infrastructure/filesystem/services/node-file-writer.service.js";
import { PackageInstaller } from "../src/infrastructure/filesystem/services/package-installer.service.js";
import { TemplateModuleScaffolder } from "../src/infrastructure/scaffolding/services/module-scaffolder.service.js";
import { PlopRenderer } from "../src/infrastructure/templates/services/plop-renderer.service.js";
import { moduleName } from "../src/lib/module-name.lib.js";
import { patchModule } from "../src/lib/patch-module.lib.js";
import { CreateService } from "../src/modules/create/application/services/create.service.js";

const scaffold = (effect: Effect.Effect<void, Error, ChildProcessSpawner.ChildProcessSpawner>) =>
  Effect.runPromise(effect.pipe(Effect.provide(NodeServices.layer)));

describe("scaffolding", () => {
  it.each(["user", "user.module", "UserModule", "user_list", "user-list"])(
    "normalizes module name %s",
    (name) => {
      expect(moduleName(name)).toEqual(
        name.includes("list")
          ? { kebab: "user-list", pascal: "UserList" }
          : { kebab: "user", pascal: "User" },
      );
    },
  );

  it("uses anchors, merges imports and leaves repeated patches unchanged", () => {
    const source =
      'import { Module } from "@effex/core";\n\n@Module()\nexport class UserModule {}\n';
    const first = patchModule(
      source,
      'import { UseLayer } from "@effex/core";',
      "",
      "@UseLayer(Service)",
      false,
    );
    expect(first).toContain('import { Module, UseLayer } from "@effex/core";');
    expect(
      patchModule(
        first,
        'import { UseLayer } from "@effex/core";',
        "",
        "@UseLayer(Service)",
        false,
      ),
    ).toBe(first);
    expect(() =>
      patchModule(
        "export class UserModule {}",
        'import { X } from "x";',
        "",
        "@UseHttp({})",
        false,
      ),
    ).toThrow('anchor "import " not found');
  });

  it("uses the workspace dependency pins in generated projects", async () => {
    const root = JSON.parse(await readFile("package.json", "utf8")) as {
      devDependencies: Record<string, string>;
    };
    for (const name of [
      "effect",
      "@effect/tsgo",
      "@types/node",
      "bun-types",
      "tsdown",
      "oxlint",
      "oxfmt",
      "vitest",
      "typescript",
      "tsrs",
    ]) {
      expect(versions[name]).toBe(root.devDependencies[name]);
    }
    const grpc = JSON.parse(await readFile("packages/client-grpc/package.json", "utf8")) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(versions["@grpc/grpc-js"]).toBe(grpc.dependencies["@grpc/grpc-js"]);
    expect(versions["@grpc/proto-loader"]).toBe(grpc.devDependencies["@grpc/proto-loader"]);
  });

  it("creates and patches projects, refusing conflicts and unsupported combinations", async () => {
    const directory = await mkdtemp(join(tmpdir(), "effex-scaffold-"));
    const previous = process.cwd();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      process.chdir(directory);
      const files = new NodeFileWriter();
      const templates = new PlopRenderer();
      const installer = new PackageInstaller();
      const create = new CreateService(files, templates);
      await create.run({
        name: "demo",
        cli: false,
        runtime: "node",
        packageManager: "pnpm",
        install: false,
        force: false,
      });
      await expect(
        create.run({
          name: "demo",
          cli: false,
          runtime: "node",
          packageManager: "pnpm",
          install: false,
          force: false,
        }),
      ).rejects.toThrow("not empty");
      await writeFile(join(directory, "demo/src/app.ts"), "old content\n");
      await create.run({
        name: "demo",
        cli: false,
        runtime: "node",
        packageManager: "pnpm",
        install: false,
        force: true,
      });
      expect(await readFile(join(directory, "demo/src/app.ts"), "utf8")).toContain("AppModule");
      process.chdir(join(directory, "demo"));
      const scaffolder = new TemplateModuleScaffolder(files, templates, installer);
      const plain = capabilities.find((spec) => spec.capability === "plain")!;
      const http = capabilities.find((spec) => spec.capability === "http")!;
      const events = capabilities.find((spec) => spec.capability === "events")!;
      await scaffold(
        scaffolder.addModule({
          name: "UserModule",
          spec: plain,
          adapter: "default",
          install: false,
          force: false,
        }),
      );
      await expect(
        scaffold(
          scaffolder.addModule({
            name: "user.module",
            spec: plain,
            adapter: "default",
            install: false,
            force: false,
          }),
        ),
      ).rejects.toThrow("already exists");
      await scaffold(
        scaffolder.addFeature({
          name: "user",
          spec: http,
          adapter: "default",
          install: false,
          force: false,
        }),
      );
      await scaffold(
        scaffolder.addModule({
          name: "peer",
          spec: http,
          adapter: "default",
          install: false,
          force: false,
        }),
      );
      const patched = await readFile("src/modules/user/user.module.ts", "utf8");
      const direct = await readFile("src/modules/peer/peer.module.ts", "utf8");
      expect(patched.replaceAll("User", "ModuleName").replaceAll("user", "module-name")).toBe(
        direct.replaceAll("Peer", "ModuleName").replaceAll("peer", "module-name"),
      );
      await expect(
        scaffold(
          scaffolder.addFeature({
            name: "user",
            spec: http,
            adapter: "default",
            install: false,
            force: false,
          }),
        ),
      ).rejects.toThrow("already uses http");
      await scaffold(
        scaffolder.addFeature({
          name: "user",
          spec: events,
          adapter: "default",
          install: false,
          force: false,
        }),
      );
      await expect(
        scaffold(
          scaffolder.addFeature({
            name: "missing",
            spec: http,
            adapter: "default",
            install: false,
            force: false,
          }),
        ),
      ).rejects.toThrow("not found");
      expect(await readFile("src/modules/user/user.module.ts", "utf8")).toContain("@UseHttp");
      expect(await readFile("src/modules/user/user.module.ts", "utf8")).toContain("@UseEvents");
      await writeFile("src/app.ts", "export class AppModule {}\n");
      await expect(
        scaffold(
          scaffolder.addModule({
            name: "broken",
            spec: plain,
            adapter: "default",
            install: false,
            force: false,
          }),
        ),
      ).rejects.toThrow("cannot patch");
      expect(await files.exists("src/modules/broken/broken.module.ts")).toBe(false);
    } finally {
      process.chdir(previous);
      log.mockRestore();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("dispatches the actual CLI and reports invalid features before writing", () => {
    execFileSync("pnpm", ["--filter", "@effex/create", "build"], { stdio: "pipe" });
    expect(() =>
      execFileSync(
        "node",
        ["apps/effex/dist/index.js", "feature:add", "--feature=plain", "--module=user"],
        { stdio: "pipe" },
      ),
    ).toThrow('feature "plain" is not addable');
    expect(() =>
      execFileSync("node", ["apps/effex/dist/index.js", "module:add", "--name=sample"], {
        stdio: "pipe",
      }),
    ).toThrow("missing --capability (non-interactive)");
    expect(() =>
      execFileSync(
        "node",
        ["apps/effex/dist/index.js", "module:add", "--name=sample", "--capability=messaging"],
        { stdio: "pipe" },
      ),
    ).toThrow("missing --adapter (non-interactive)");
  }, 60_000);
});
