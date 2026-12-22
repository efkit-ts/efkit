import type { CommandContext } from "@efkit/cli";
import type { ModuleContext } from "@efkit/core";
import { createApplication } from "@efkit/app";
import { Module, serviceKey, UseLayer } from "@efkit/core";
import { Terminal } from "effect";
import { Effect } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { platformServices } from "#test-platform";
import type {
  DatabaseChoice,
  DatabaseOrm,
  ScaffoldInput,
} from "../src/contracts/dtos/scaffold.dto.js";
import { CapabilitySelector } from "../src/contracts/abstracts/capability-selector.abstract.js";
import { ConnectionCatalog } from "../src/contracts/abstracts/connection-catalog.abstract.js";
import { ModuleScaffolder } from "../src/contracts/abstracts/module-scaffolder.abstract.js";
import { Prompter } from "../src/contracts/abstracts/prompter.abstract.js";
import { capabilities } from "../src/contracts/consts/capabilities.js";
import { versions } from "../src/contracts/consts/versions.js";
import { PackageInstaller } from "../src/infrastructure/filesystem/services/package-installer.service.js";
import { TerminalCapabilitySelector } from "../src/infrastructure/prompts/services/capability-selector.service.js";
import { TerminalPrompter } from "../src/infrastructure/prompts/services/choose.service.js";
import { SourceConnectionCatalog } from "../src/infrastructure/scaffolding/services/connection-catalog.service.js";
import { TemplateModuleScaffolder } from "../src/infrastructure/scaffolding/services/module-scaffolder.service.js";
import { addArrayEntry } from "../src/lib/add-array-entry.lib.js";
import { moduleName } from "../src/lib/module-name.lib.js";
import { declareModuleSettings } from "../src/lib/module-settings.lib.js";
import { patchModule } from "../src/lib/patch-module.lib.js";
import { CreateService } from "../src/modules/create/application/services/create.service.js";
import { ModuleAddHandler } from "../src/modules/module-add/presentation/handlers/module-add.handlers.js";
import { ResolveDatabaseOptions } from "../src/modules/module-add/presentation/handlers/resolve-database-options.handlers.js";
import { ResolveModuleOptions } from "../src/modules/module-add/presentation/handlers/resolve-module-options.handlers.js";
import { ScaffoldModule } from "../src/modules/module-add/presentation/handlers/scaffold-module.handlers.js";
import { fileWriter } from "./support/file-writer.js";
import { pathResolver } from "./support/path-resolver.js";
import { templateRenderer } from "./support/template-renderer.js";
const scaffold = (effect: Effect.Effect<void, Error, ChildProcessSpawner.ChildProcessSpawner>) =>
  Effect.runPromise(effect.pipe(Effect.provide(platformServices())));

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
      'import { Module } from "@efkit/core";\n\n@Module()\nexport class UserModule {}\n';
    const first = patchModule(
      source,
      'import { UseLayer } from "@efkit/core";',
      "",
      "@UseLayer(Service)",
      false,
    );
    expect(first).toContain('import { Module, UseLayer } from "@efkit/core";');
    expect(
      patchModule(
        first,
        'import { UseLayer } from "@efkit/core";',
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
    const grpc = JSON.parse(
      await readFile("packages/extensions/client-grpc/package.json", "utf8"),
    ) as {
      devDependencies: Record<string, string>;
    };
    expect(versions["@grpc/grpc-js"]).toBe(grpc.devDependencies["@grpc/grpc-js"]);
    expect(versions["@grpc/proto-loader"]).toBe(grpc.devDependencies["@grpc/proto-loader"]);
    const orm = JSON.parse(
      await readFile("packages/extensions/mikro-orm/package.json", "utf8"),
    ) as {
      devDependencies: Record<string, string>;
    };
    expect(versions["@mikro-orm/core"]).toBe(orm.devDependencies["@mikro-orm/core"]);
    expect(versions["@mikro-orm/sqlite"]).toBe(orm.devDependencies["@mikro-orm/sqlite"]);
    const ui = JSON.parse(await readFile("examples/example-ui-ripple/package.json", "utf8")) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(versions["ripple"]).toBe(ui.dependencies["ripple"]);
    expect(versions["vite"]).toBe(ui.devDependencies["vite"]);
    expect(versions["@tailwindcss/vite"]).toBe(ui.devDependencies["@tailwindcss/vite"]);
    expect(versions["tailwindcss"]).toBe(ui.devDependencies["tailwindcss"]);
    const react = JSON.parse(await readFile("examples/example-ui-react/package.json", "utf8")) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(versions["react"]).toBe(react.dependencies["react"]);
    expect(versions["react-dom"]).toBe(react.dependencies["react-dom"]);
    expect(versions["@types/react"]).toBe(react.devDependencies["@types/react"]);
    expect(versions["@types/react-dom"]).toBe(react.devDependencies["@types/react-dom"]);
  });

  it("creates a UI application started by Vite, and refuses what the UI platform does not run on", async () => {
    const directory = await mkdtemp(join(tmpdir(), "efkit-scaffold-ui-"));
    const previous = process.cwd();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      process.chdir(directory);
      const create = new CreateService(fileWriter(), pathResolver(), templateRenderer());
      const base = {
        name: "site",
        cli: false,
        runtime: "node",
        packageManager: "pnpm",
        install: false,
        force: false,
      };
      await create.run({ ...base, ui: "ripple" });
      const manifest = JSON.parse(await readFile("site/package.json", "utf8")) as {
        scripts: Record<string, string>;
        dependencies: Record<string, string>;
        devDependencies: Record<string, string>;
      };
      expect(manifest.scripts).toMatchObject({
        dev: "vite",
        build: "vite build",
        start: "node dist/server/main.js",
      });
      expect(manifest.dependencies).toMatchObject({
        "@effect/platform-browser": versions["@effect/platform-browser"],
        "@effect/platform-node": versions["@effect/platform-node"],
        "@efkit/ui-platform-ripple": "latest",
        ripple: versions["ripple"],
      });
      expect(manifest.devDependencies).toMatchObject({
        "@efkit/vite": "latest",
        "@tailwindcss/vite": versions["@tailwindcss/vite"],
        tailwindcss: versions["tailwindcss"],
        vite: versions["vite"],
      });
      expect(manifest.devDependencies).not.toHaveProperty("tsdown");
      const files = await readdir("site", { recursive: true });
      for (const file of [
        "vite.config.ts",
        "src/main.ts",
        "src/assets/styles.css",
        "src/assets/logo.svg",
        "src/routes.gen.ts",
        "src/shared/components/not-found.tsrx",
        "src/modules/site/components/app-shell.tsrx",
        "src/modules/site/components/theme.tsrx",
        "src/modules/counter/actions/bump.actions.ts",
        "src/modules/counter/actions/bump.handler.actions.ts",
        "public/robots.txt",
      ]) {
        expect(files).toContain(file);
      }
      expect(files).not.toContain("tsdown.config.ts");
      expect(files).not.toContain("src/cli.ts");
      expect(files.some((file) => file.includes("logging"))).toBe(false);
      const nodeMain = await readFile("site/src/main.ts", "utf8");
      expect(nodeMain).toContain("NodeHttpServer.layer(createServer, { port })");
      expect(nodeMain).toContain("RippleUiPlatform.layer()");
      expect(await readFile("site/vite.config.ts", "utf8")).toContain("tailwindcss()");
      expect(await readFile("site/src/assets/styles.css", "utf8")).toContain(
        '@import "tailwindcss"',
      );
      expect(await readFile("site/src/modules/site/components/theme.tsrx", "utf8")).toContain(
        "@apply rounded-md",
      );
      expect(await readFile("site/src/config/env.d.ts", "utf8")).toContain("virtual:efkit/assets");
      const tsconfig = JSON.parse(await readFile("site/tsconfig.json", "utf8"));
      expect(tsconfig.extends).toBe("@efkit/config/ts-config.ripple.json");
      expect(tsconfig.tsrx).toEqual({ compiler: "ripple/compiler" });
      expect(tsconfig.include).toContain("src/**/*.tsrx");
      await create.run({ ...base, name: "bun-site", runtime: "bun", ui: "ripple" });
      const bunManifest = JSON.parse(await readFile("bun-site/package.json", "utf8")) as {
        scripts: Record<string, string>;
        dependencies: Record<string, string>;
        devDependencies: Record<string, string>;
      };
      expect(bunManifest.scripts).toMatchObject({ dev: "vite", start: "bun dist/server/main.js" });
      expect(bunManifest.dependencies).toMatchObject({
        "@effect/platform-bun": versions["@effect/platform-bun"],
      });
      expect(bunManifest.dependencies).not.toHaveProperty("@effect/platform-node");
      expect(bunManifest.devDependencies).toMatchObject({
        "bun-types": versions["bun-types"],
        "@types/node": versions["@types/node"],
      });
      const bunMain = await readFile("bun-site/src/main.ts", "utf8");
      expect(bunMain).toContain("BunHttpServer.layer({ port })");
      expect(bunMain).toContain("BunRuntime.runMain");
      expect(bunMain).not.toContain("node:http");
      await expect(create.run({ ...base, name: "cli", cli: true, ui: "ripple" })).rejects.toThrow(
        "--cli",
      );
      await expect(create.run({ ...base, name: "other", ui: "vue" })).rejects.toThrow(
        "Unknown UI runtime",
      );
    } finally {
      process.chdir(previous);
      log.mockRestore();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("creates a UI application on React, with React components and the React runtime", async () => {
    const directory = await mkdtemp(join(tmpdir(), "efkit-scaffold-react-"));
    const previous = process.cwd();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      process.chdir(directory);
      const create = new CreateService(fileWriter(), pathResolver(), templateRenderer());
      await create.run({
        name: "site",
        cli: false,
        runtime: "node",
        packageManager: "pnpm",
        install: false,
        force: false,
        ui: "react",
      });
      const manifest = JSON.parse(await readFile("site/package.json", "utf8")) as {
        scripts: Record<string, string>;
        dependencies: Record<string, string>;
        devDependencies: Record<string, string>;
      };
      expect(manifest.scripts).toMatchObject({
        dev: "vite",
        build: "vite build",
        start: "node dist/server/main.js",
      });
      expect(manifest.dependencies).toMatchObject({
        "@efkit/ui-platform": "latest",
        "@efkit/ui-platform-react": "latest",
        react: versions["react"],
        "react-dom": versions["react-dom"],
      });
      expect(manifest.dependencies).not.toHaveProperty("@efkit/ui-platform-ripple");
      expect(manifest.dependencies).not.toHaveProperty("ripple");
      expect(manifest.devDependencies).toMatchObject({
        "@efkit/vite": "latest",
        "@types/react": versions["@types/react"],
        "@types/react-dom": versions["@types/react-dom"],
        vite: versions["vite"],
      });
      const files = await readdir("site", { recursive: true });
      for (const file of [
        "vite.config.ts",
        "src/main.ts",
        "src/assets/styles.css",
        "src/assets/logo.svg",
        "src/routes.gen.ts",
        "src/shared/components/not-found.tsx",
        "src/modules/site/components/app-shell.tsx",
        "src/modules/counter/actions/bump.handler.actions.ts",
        "public/robots.txt",
      ]) {
        expect(files).toContain(file);
      }
      expect(files.some((file) => file.endsWith(".tsrx"))).toBe(false);
      expect(await readFile("site/src/main.ts", "utf8")).toContain("ReactUiPlatform.layer()");
      expect(await readFile("site/vite.config.ts", "utf8")).toContain("react()");
      expect(await readFile("site/src/config/env.d.ts", "utf8")).toContain("export const files");
      expect(
        await readFile("site/src/modules/site/components/app-shell.tsx", "utf8"),
      ).not.toContain("virtual:efkit/assets");
      expect(await readFile("site/src/routes.gen.ts", "utf8")).toContain(
        "@efkit/ui-platform/router",
      );
      const tsconfig = JSON.parse(await readFile("site/tsconfig.json", "utf8"));
      expect(tsconfig.extends).toBe("@efkit/config/ts-config.react.json");
      expect(tsconfig.include).toContain("src/**/*.tsx");
      await create.run({
        name: "bun-site",
        cli: false,
        runtime: "bun",
        packageManager: "pnpm",
        install: false,
        force: false,
        ui: "react",
      });
      const bunManifest = JSON.parse(await readFile("bun-site/package.json", "utf8")) as {
        dependencies: Record<string, string>;
      };
      expect(bunManifest.dependencies).toHaveProperty(
        "@effect/platform-bun",
        versions["@effect/platform-bun"],
      );
      expect(bunManifest.dependencies).not.toHaveProperty("@effect/platform-node");
      const bunMain = await readFile("bun-site/src/main.ts", "utf8");
      expect(bunMain).toContain("BunHttpServer.layer({ port })");
      expect(bunMain).toContain("BunRuntime.runMain");
      expect(bunMain).not.toContain("node:http");
    } finally {
      process.chdir(previous);
      log.mockRestore();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("creates and patches projects, refusing conflicts and unsupported combinations", async () => {
    const directory = await mkdtemp(join(tmpdir(), "efkit-scaffold-"));
    const previous = process.cwd();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      process.chdir(directory);
      const files = fileWriter();
      const templates = templateRenderer();
      const installer = new PackageInstaller();
      const create = new CreateService(files, pathResolver(), templates);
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
      const scaffolder = new TemplateModuleScaffolder(files, pathResolver(), templates, installer);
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
      if (directory) {
        await rm(directory, { recursive: true, force: true });
      }
    }
  });

  it("anchors on a module decorator that carries options", () => {
    const source =
      'import { Module } from "@efkit/core";\n\n@Module({ visibility: "global", deps: () => [] })\nexport class UserModule {}\n';
    const first = patchModule(
      source,
      'import { UseHttp } from "@efkit/http";',
      'const route = "users";\n',
      "@UseHttp({ route })",
      false,
    );
    expect(first).toContain(
      'const route = "users";\n\n@Module({ visibility: "global", deps: () => [] })\n@UseHttp({ route })\nexport class UserModule {}',
    );
    expect(() =>
      patchModule("export class UserModule {}", "", "", "@UseModule(OtherModule)", true),
    ).toThrow('anchor "@Module()" not found');
  });

  it("gives a module its settings identity and extends the sections it declares", () => {
    const user = { kebab: "user", pascal: "User" };
    const fresh =
      'import { Module } from "@efkit/core";\n\n@Module()\nexport class UserModule {}\n';
    const first = declareModuleSettings(
      fresh,
      user,
      '  readonly "client-fetch"?: { readonly baseUrl?: string };\n',
    );
    expect(first).toBe(
      [
        'import { Module } from "@efkit/core";',
        "",
        '/** The application settings UserModule owns, passed to `createApplication` under `"@app/user"`. */',
        "interface UserSettings {",
        '  readonly "client-fetch"?: { readonly baseUrl?: string };',
        "}",
        "",
        'declare module "@efkit/core" {',
        "  interface ApplicationModuleSettings {",
        '    readonly "@app/user": UserSettings;',
        "  }",
        "}",
        "",
        '@Module({ namespace: "app", name: "user" })',
        "export class UserModule {}",
        "",
      ].join("\n"),
    );
    const second = declareModuleSettings(
      first,
      user,
      '  readonly "messaging-socketio"?: { readonly port?: number };\n',
    );
    expect(second.match(/interface ApplicationModuleSettings/g)).toHaveLength(1);
    expect(second).toContain(
      [
        "interface UserSettings {",
        '  readonly "messaging-socketio"?: { readonly port?: number };',
        '  readonly "client-fetch"?: { readonly baseUrl?: string };',
      ].join("\n"),
    );
    expect(declareModuleSettings(second, user, "")).toContain(
      '@Module({ namespace: "app", name: "user" })',
    );
    const decorated = fresh.replace("@Module()", '@Module({ visibility: "global" })');
    expect(declareModuleSettings(decorated, user, "")).toContain(
      '@Module({ namespace: "app", name: "user", visibility: "global" })',
    );
    const multiline = fresh.replace("@Module()", '@Module({\n  visibility: "global",\n})');
    expect(declareModuleSettings(multiline, user, "")).toContain(
      '@Module({ namespace: "app", name: "user",\n  visibility: "global",\n})',
    );
    const foreign = fresh.replace("@Module()", '@Module({ namespace: "acme", name: "user" })');
    expect(() => declareModuleSettings(foreign, user, "")).toThrow(
      'UserModule already declares identity "@acme/user"; generated settings need "@app/user"',
    );
    expect(() => declareModuleSettings("export class UserModule {}", user, "")).toThrow(
      'anchor "@Module()" not found',
    );
  });

  it("writes module-owned settings for configured adapters, once per module and per feature", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const previous = process.cwd();
    let directory: string | undefined;
    try {
      const created = await project("efkit-settings-");
      directory = created.directory;
      const { scaffolder } = created;
      const spec = (capability: string, adapter: string) =>
        capabilities.find(
          (candidate) =>
            candidate.capability === capability && candidate.adapters.includes(adapter),
        )!;
      const input = (name: string, capability: string, adapter: string) => ({
        name,
        spec: spec(capability, adapter),
        adapter,
        install: false,
        force: false,
      });
      const read = (path: string) => readFile(path, "utf8");
      await scaffold(scaffolder.addModule(input("orders", "tasks", "bullmq")));
      await scaffold(scaffolder.addModule(input("billing", "tasks", "bullmq")));
      const orders = await read("src/modules/orders/orders.module.ts");
      expect(orders).toContain("interface OrdersSettings {");
      expect(orders).toContain('readonly "tasks-bullmq"?: {');
      expect(orders).toContain('readonly "@app/orders": OrdersSettings;');
      expect(orders).toContain('@Module({ namespace: "app", name: "orders" })');
      expect(orders).toContain('own?.["tasks-bullmq"]?.connection');
      expect(orders).toContain('host: String(connection?.host ?? "127.0.0.1")');
      const billing = await read("src/modules/billing/billing.module.ts");
      expect(billing).toContain('readonly "@app/billing": BillingSettings;');
      expect(billing).not.toContain("@app/orders");
      // A plain module gains its identity and registry claim with its first configured feature.
      await scaffold(
        scaffolder.addModule({
          ...input("users", "plain", "default"),
          spec: capabilities.find((candidate) => candidate.capability === "plain")!,
        }),
      );
      expect(await read("src/modules/users/users.module.ts")).toBe(
        'import { Module } from "@efkit/core";\n\n@Module()\nexport class UsersModule {}\n',
      );
      await scaffold(scaffolder.addFeature(input("users", "client", "fetch")));
      await scaffold(scaffolder.addFeature(input("users", "messaging", "socketio")));
      const users = await read("src/modules/users/users.module.ts");
      expect(users.match(/interface ApplicationModuleSettings/g)).toHaveLength(1);
      expect(users.match(/@Module\(/g)).toHaveLength(1);
      expect(users).toContain('@Module({ namespace: "app", name: "users" })');
      expect(users).toContain('readonly "client-fetch"?: { readonly baseUrl?: string };');
      expect(users).toContain('readonly "messaging-socketio"?: { readonly port?: number };');
      expect(users).toContain('own?.["client-fetch"]?.baseUrl ?? "http://127.0.0.1:3000"');
      expect(users).toContain('own?.["messaging-socketio"]?.port ?? 3003');
      expect(await read("src/config/application.ts")).toBe(
        'export const config = { app: { logger: { level: "Info" as const } } };\n',
      );
      // A module that declares another identity keeps it; the feature fails before writing.
      await scaffold(
        scaffolder.addModule({
          ...input("legacy", "plain", "default"),
          spec: capabilities.find((candidate) => candidate.capability === "plain")!,
        }),
      );
      const path = "src/modules/legacy/legacy.module.ts";
      const legacy = (await read(path)).replace("@Module()", '@Module({ visibility: "global" })');
      await writeFile(path, legacy);
      await scaffold(scaffolder.addFeature(input("legacy", "rpc", "grpc")));
      expect(await read(path)).toContain(
        '@Module({ namespace: "app", name: "legacy", visibility: "global" })',
      );
      await writeFile(
        path,
        legacy.replace(
          '@Module({ visibility: "global" })',
          '@Module({ namespace: "acme", name: "legacy" })',
        ),
      );
      const conflicting = await read(path);
      await expect(
        scaffold(scaffolder.addFeature(input("legacy", "tasks", "agenda"))),
      ).rejects.toThrow(
        'LegacyModule already declares identity "@acme/legacy"; generated settings need "@app/legacy"',
      );
      expect(await read(path)).toBe(conflicting);
    } finally {
      process.chdir(previous);
      log.mockRestore();
      if (directory) {
        await rm(directory, { recursive: true, force: true });
      }
    }
  });

  it("dispatches the actual CLI and reports invalid features before writing", () => {
    execFileSync("pnpm", ["--filter", "@efkit/create", "build"], { stdio: "pipe" });
    expect(() =>
      execFileSync(
        "node",
        ["apps/efkit/dist/index.js", "feature:add", "--feature=plain", "--module=user"],
        { stdio: "pipe" },
      ),
    ).toThrow('feature "plain" is not addable');
    expect(() =>
      execFileSync("node", ["apps/efkit/dist/index.js", "module:add", "--name=sample"], {
        stdio: "pipe",
      }),
    ).toThrow("missing --capability (non-interactive)");
    expect(() =>
      execFileSync(
        "node",
        ["apps/efkit/dist/index.js", "module:add", "--name=sample", "--capability=messaging"],
        { stdio: "pipe" },
      ),
    ).toThrow("missing --adapter (non-interactive)");
    expect(() =>
      execFileSync(
        "node",
        [
          "apps/efkit/dist/index.js",
          "module:add",
          "--name=sample",
          "--capability=plain",
          "--connection=x",
        ],
        { stdio: "pipe" },
      ),
    ).toThrow("missing --database (non-interactive)");
  }, 60_000);
});

/** A fresh project in a temporary directory, with the helpers its tests need. */
async function project(prefix: string) {
  const directory = await mkdtemp(join(tmpdir(), prefix));
  const files = fileWriter();
  const templates = templateRenderer();
  process.chdir(directory);
  await new CreateService(files, pathResolver(), templates).run({
    name: "demo",
    cli: false,
    runtime: "node",
    packageManager: "pnpm",
    install: false,
    force: false,
  });
  process.chdir(join(directory, "demo"));
  return {
    directory,
    files,
    scaffolder: new TemplateModuleScaffolder(
      files,
      pathResolver(),
      templates,
      new PackageInstaller(),
    ),
  };
}

/** Every file of the current project, by path, without installed or built output. */
async function snapshot() {
  const entries: Record<string, string> = {};
  const visit = async (directory: string): Promise<void> => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules" && entry.name !== "dist") {
          await visit(path);
        }
      } else {
        entries[path] = await readFile(path, "utf8");
      }
    }
  };
  await visit(process.cwd());
  return entries;
}

const mikroOrm = (connection: string, existing = false): DatabaseChoice => ({
  orm: "mikro-orm",
  connection,
  existing,
});

describe("database scaffolding", () => {
  it("appends an entry to an exported array with its import, once", () => {
    const user = 'import { User } from "../schemas/user.schemas.js";';
    const post = 'import { Post } from "../schemas/post.schemas.js";';
    const first = addArrayEntry(
      "export const peopleEntities = [];\n",
      "peopleEntities",
      "User",
      user,
    );
    expect(first).toBe(`${user}\nexport const peopleEntities = [User];\n`);
    const second = addArrayEntry(first, "peopleEntities", "Post", post);
    expect(second).toBe(`${post}\n${user}\nexport const peopleEntities = [User, Post];\n`);
    expect(addArrayEntry(second, "peopleEntities", "Post", post)).toBe(second);
    expect(() =>
      addArrayEntry("export const other = [];\n", "peopleEntities", "User", user),
    ).toThrow('anchor "peopleEntities = []" not found');
    // An object property, such as a data source's `entities: []`.
    const source =
      "export function create() {\n  return new DataSource({\n    entities: [],\n  });\n}\n";
    const property = addArrayEntry(source, "entities", "UserSchema", user);
    expect(property).toBe(
      `${user}\nexport function create() {\n  return new DataSource({\n    entities: [UserSchema],\n  });\n}\n`,
    );
    expect(addArrayEntry(property, "entities", "UserSchema", user)).toBe(property);
  });

  it("writes a new connection once and adds each module's entity and repository to it", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const previous = process.cwd();
    let directory: string | undefined;
    try {
      const created = await project("efkit-database-");
      directory = created.directory;
      const { files, scaffolder } = created;
      const plain = capabilities.find((spec) => spec.capability === "plain")!;
      const add = (name: string, database: DatabaseChoice, force = false) =>
        scaffold(
          scaffolder.addModule({
            name,
            spec: plain,
            adapter: "default",
            install: false,
            force,
            database,
          }),
        );
      const read = (path: string) => readFile(path, "utf8");
      const once = ["src/infrastructure/database/database.module.ts", "src/app.ts", ".env.example"];
      expect(
        await Effect.runPromise(
          new SourceConnectionCatalog(files, pathResolver()).list("mikro-orm"),
        ),
      ).toEqual([]);

      await add("user", mikroOrm("people"));
      const database = await read("src/infrastructure/database/database.module.ts");
      expect(database).toContain("// efkit:connection mikro-orm people\n@UseMikroOrm(");
      expect(database).toContain('{ name: "people" }');
      expect(database).toContain(
        'import { peopleEntities } from "./connections/people.connections.js";',
      );
      expect(database).toContain("entities: peopleEntities,");
      expect(await read("src/infrastructure/database/connections/people.connections.ts")).toBe(
        'import { User } from "../schemas/user.schemas.js";\nexport const peopleEntities = [User];\n',
      );
      expect(await read("src/infrastructure/database/schemas/user.schemas.ts")).toContain(
        "export class User extends userSchema.class {}",
      );
      const userModule = await read("src/modules/user/user.module.ts");
      expect(userModule).toContain("@UseLayer(UserRepository)");
      expect(userModule).toContain('from "./infrastructure/repositories/user.repositories.js"');
      expect(
        await read("src/modules/user/infrastructure/repositories/user.repositories.ts"),
      ).toContain('MikroOrmDatabase.key("people")');
      const app = await read("src/app.ts");
      expect(app).toContain("@UseModule(DatabaseModule, { shared: true })");
      expect(app).toContain(
        'import { DatabaseModule } from "./infrastructure/database/database.module.js";',
      );
      expect(await read(".env.example")).toBe("PEOPLE_DATABASE_URL=people.sqlite\n");
      const manifest = JSON.parse(await read("package.json")) as {
        dependencies: Record<string, string>;
      };
      expect(manifest.dependencies).toMatchObject({
        "@mikro-orm/core": "7.2.16",
        "@mikro-orm/sqlite": "7.2.16",
        "@efkit/mikro-orm": "latest",
      });

      // A second module of the same connection leaves the connection files as they are;
      // the app only gains the module's own composition.
      const before = await Promise.all(once.map(read));
      await add("post", mikroOrm("people", true));
      const after = await Promise.all(once.map(read));
      expect(after.slice(0, 1)).toEqual(before.slice(0, 1));
      expect(after[2]!).toBe(before[2]!);
      expect(after[1]).toBe(
        before[1]!
          .replace(
            'from "./modules/user/user.module.js";',
            'from "./modules/user/user.module.js";\nimport { PostModule } from "./modules/post/post.module.js";',
          )
          .replace("@UseModule(UserModule)", "@UseModule(UserModule)\n@UseModule(PostModule)"),
      );
      expect(await read("src/infrastructure/database/connections/people.connections.ts")).toBe(
        'import { Post } from "../schemas/post.schemas.js";\nimport { User } from "../schemas/user.schemas.js";\nexport const peopleEntities = [User, Post];\n',
      );
      expect(await files.exists("src/infrastructure/database/schemas/post.schemas.ts")).toBe(true);

      // A new connection joins the same database module and adds one environment line.
      await add("audit", mikroOrm("audit"));
      const patched = await read("src/infrastructure/database/database.module.ts");
      expect(patched.match(/\/\/ efkit:connection mikro-orm \S+/g)).toEqual([
        "// efkit:connection mikro-orm people",
        "// efkit:connection mikro-orm audit",
      ]);
      expect(patched.match(/@UseMikroOrm\(/g)).toHaveLength(2);
      expect(await read("src/infrastructure/database/connections/audit.connections.ts")).toContain(
        "auditEntities = [Audit]",
      );
      expect(await read(".env.example")).toBe(
        "PEOPLE_DATABASE_URL=people.sqlite\nAUDIT_DATABASE_URL=audit.sqlite\n",
      );
      expect(
        await Effect.runPromise(
          new SourceConnectionCatalog(files, pathResolver()).list("mikro-orm"),
        ),
      ).toEqual(["people", "audit"]);

      // A conflict is reported before anything is written.
      await writeFile("src/infrastructure/database/schemas/ghost.schemas.ts", "stale\n");
      await expect(add("ghost", mikroOrm("people", true))).rejects.toThrow("already exists");
      expect(await files.exists("src/modules/ghost/ghost.module.ts")).toBe(false);
    } finally {
      process.chdir(previous);
      log.mockRestore();
      if (directory) {
        await rm(directory, { recursive: true, force: true });
      }
    }
  });
});

/** A prompter with scripted answers that records what it was asked. */
class ScriptedPrompter extends Prompter {
  readonly asked: string[] = [];
  readonly #answers: string[];

  constructor(...answers: string[]) {
    super();
    this.#answers = answers;
  }

  override choose(value: string | undefined, flag: string, choices: readonly string[]) {
    if (value !== undefined) {
      return Effect.succeed(value);
    }
    this.asked.push(`choose ${flag} [${choices.join(",")}]`);
    const answer = this.#answers.shift();
    return answer !== undefined && choices.includes(answer)
      ? Effect.succeed(answer)
      : // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        Effect.fail(new Error(`no answer for ${flag}`));
  }

  override text(value: string | undefined, flag: string, message: string) {
    if (value !== undefined) {
      return Effect.succeed(value);
    }
    this.asked.push(`text ${message}`);
    const answer = this.#answers.shift();
    return answer === undefined
      ? // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        Effect.fail(new Error(`no answer for ${flag}`))
      : Effect.succeed(answer);
  }
}

/** Lists the given MikroORM connections and no connection of the other ORMs. */
class ListedConnections extends ConnectionCatalog {
  constructor(private readonly names: readonly string[]) {
    super();
  }

  override list(orm: DatabaseOrm) {
    return Effect.succeed(orm === "mikro-orm" ? this.names : []);
  }
}

const plain = capabilities.find((spec) => spec.capability === "plain")!;
const moduleInput: ScaffoldInput = {
  name: "user",
  spec: plain,
  adapter: "default",
  install: false,
  force: false,
};

/** Runs the database step with the given prompter and connections. */
function resolveFlags(prompter: Prompter, catalog: ConnectionCatalog, flags: ModuleAddFlags) {
  let result: ScaffoldInput;
  @Module()
  @UseLayer(ResolveDatabaseOptions)
  class ResolveRoot {
    onApplicationExecute(module: ModuleContext) {
      return module
        .get(ResolveDatabaseOptions)
        .handle({ input: moduleInput, database: flags.database, connection: flags.connection })
        .pipe(
          Effect.provideService(serviceKey(Prompter), prompter),
          Effect.provideService(serviceKey(ConnectionCatalog), catalog),
          Effect.provide(platformServices()),
          Effect.tap((value) =>
            Effect.sync(() => {
              result = value;
            }),
          ),
        );
    }
  }
  return Effect.runPromise(
    createApplication(ResolveRoot, {
      app: { logger: { level: "None" } },
    }),
  ).then(() => result!);
}

interface ModuleAddFlags {
  readonly database?: string | undefined;
  readonly connection?: string | undefined;
}

const withDatabase = (connection: string, existing: boolean): ScaffoldInput => ({
  ...moduleInput,
  database: { orm: "mikro-orm", connection, existing },
});

/** Makes stdin look like a terminal for one test. */
function terminal() {
  const descriptor = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
  Object.defineProperty(process.stdin, "isTTY", { value: true, configurable: true });
  return () => {
    if (descriptor) {
      Object.defineProperty(process.stdin, "isTTY", descriptor);
    } else {
      delete (process.stdin as { isTTY?: boolean }).isTTY;
    }
  };
}

describe("database choices in module:add", () => {
  it("resolves supplied flags without a terminal", async () => {
    const prompter = new TerminalPrompter();
    const empty = new ListedConnections([]);
    const listed = new ListedConnections(["people", "people-a"]);
    await expect(resolveFlags(prompter, empty, {})).resolves.toBe(moduleInput);
    await expect(resolveFlags(prompter, empty, { database: "none" })).resolves.toBe(moduleInput);
    await expect(
      resolveFlags(prompter, empty, { database: "none", connection: "x" }),
    ).rejects.toThrow("--connection requires a --database ORM");
    await expect(resolveFlags(prompter, empty, { connection: "x" })).rejects.toThrow(
      "missing --database (non-interactive)",
    );
    await expect(resolveFlags(prompter, empty, { database: "mikro-orm" })).rejects.toThrow(
      "missing --connection (non-interactive)",
    );
    await expect(resolveFlags(prompter, empty, { database: "unknown" })).rejects.toThrow(
      'Invalid --database "unknown"; choose: none, mikro-orm, typeorm, drizzle',
    );
    for (const connection of ["new", "1bad"]) {
      await expect(
        resolveFlags(prompter, empty, { database: "mikro-orm", connection }),
      ).rejects.toThrow(`Invalid --connection "${connection}"`);
    }
    await expect(
      resolveFlags(prompter, listed, { database: "mikro-orm", connection: "people" }),
    ).resolves.toEqual(withDatabase("people", true));
    await expect(
      resolveFlags(prompter, listed, { database: "mikro-orm", connection: "audit" }),
    ).resolves.toEqual(withDatabase("audit", false));
    await expect(
      resolveFlags(prompter, listed, { database: "mikro-orm", connection: "people_a" }),
    ).rejects.toThrow('Connection "people_a" collides with existing connection "people-a"');
    await expect(
      resolveFlags(prompter, listed, { database: "mikro-orm", connection: "people-a" }),
    ).resolves.toEqual(withDatabase("people-a", true));
  });

  it("prompts for the missing choices in a terminal, in order", async () => {
    const restore = terminal();
    try {
      const fresh = new ScriptedPrompter("mikro-orm", "new", "people");
      await expect(resolveFlags(fresh, new ListedConnections([]), {})).resolves.toEqual(
        withDatabase("people", false),
      );
      expect(fresh.asked).toEqual([
        "choose database [none,mikro-orm,typeorm,drizzle]",
        "choose connection [new]",
        "text Connection name",
      ]);

      const listed = new ScriptedPrompter("mikro-orm", "people");
      await expect(resolveFlags(listed, new ListedConnections(["people"]), {})).resolves.toEqual(
        withDatabase("people", true),
      );
      expect(listed.asked).toEqual([
        "choose database [none,mikro-orm,typeorm,drizzle]",
        "choose connection [people,new]",
      ]);

      const supplied = new ScriptedPrompter("mikro-orm");
      await expect(
        resolveFlags(supplied, new ListedConnections([]), { connection: "x" }),
      ).resolves.toEqual(withDatabase("x", false));
      expect(supplied.asked).toEqual(["choose database [none,mikro-orm,typeorm,drizzle]"]);

      const named = new ScriptedPrompter("new", "ledger");
      await expect(
        resolveFlags(named, new ListedConnections(["people"]), { database: "mikro-orm" }),
      ).resolves.toEqual(withDatabase("ledger", false));
      expect(named.asked).toEqual(["choose connection [people,new]", "text Connection name"]);

      const picked = new ScriptedPrompter("people");
      await expect(
        resolveFlags(picked, new ListedConnections(["people"]), { database: "mikro-orm" }),
      ).resolves.toEqual(withDatabase("people", true));
      expect(picked.asked).toEqual(["choose connection [people,new]"]);

      const none = new ScriptedPrompter();
      await expect(
        resolveFlags(none, new ListedConnections([]), { database: "none" }),
      ).resolves.toBe(moduleInput);
      expect(none.asked).toEqual([]);
    } finally {
      restore();
    }
  });

  it("stops the command before any file is written when a prompt is cancelled", async () => {
    const restore = terminal();
    const log = vi.spyOn(console, "log").mockImplementation(() => "");
    const previous = process.cwd();
    let directory: string | undefined;
    const quit = new Terminal.QuitError({});
    class Quitting extends Prompter {
      override choose(): Effect.Effect<string, Error | Terminal.QuitError> {
        return Effect.fail(quit);
      }
      override text(): Effect.Effect<string, Error | Terminal.QuitError> {
        return Effect.fail(quit);
      }
    }
    try {
      const created = await project("efkit-cancelled-");
      directory = created.directory;
      const { files, scaffolder } = created;
      const prompter = new Quitting();
      const before = await snapshot();
      @Module()
      @UseLayer(ResolveModuleOptions)
      @UseLayer(ResolveDatabaseOptions)
      @UseLayer(ScaffoldModule)
      @UseLayer(ModuleAddHandler)
      class ModuleAddRoot {
        onApplicationExecute(module: ModuleContext) {
          const chain = module.get(ModuleAddHandler) as {
            handle(context: CommandContext): Effect.Effect<unknown, unknown, never>;
          };
          return chain
            .handle({ payload: { name: "user", capability: "plain" } } as CommandContext)
            .pipe(
              Effect.provideService(serviceKey(Prompter), prompter),
              Effect.provideService(
                serviceKey(CapabilitySelector),
                new TerminalCapabilitySelector(prompter),
              ),
              Effect.provideService(
                serviceKey(ConnectionCatalog),
                new SourceConnectionCatalog(files, pathResolver()),
              ),
              Effect.provideService(serviceKey(ModuleScaffolder), scaffolder),
            );
        }
      }
      await expect(
        Effect.runPromise(
          createApplication(ModuleAddRoot, {
            app: { logger: { level: "None" } },
          }),
        ),
      ).rejects.toBe(quit);
      expect(await snapshot()).toEqual(before);
    } finally {
      restore();
      process.chdir(previous);
      log.mockRestore();
      if (directory) {
        await rm(directory, { recursive: true, force: true });
      }
    }
  });

  it("adds a module without a database from a non-interactive terminal", async () => {
    const cli = resolve("apps/efkit/dist/index.js");
    execFileSync("pnpm", ["--filter", "@efkit/create", "build"], { stdio: "pipe" });
    const log = vi.spyOn(console, "log").mockImplementation(() => "");
    const previous = process.cwd();
    let directory: string | undefined;
    try {
      const created = await project("efkit-cli-");
      directory = created.directory;
      execFileSync("node", [cli, "module:add", "--name=s", "--capability=plain"], {
        stdio: "pipe",
      });
      expect(await created.files.exists("src/modules/s/s.module.ts")).toBe(true);
      expect(await created.files.exists("src/infrastructure/database")).toBe(false);
      expect(await created.files.exists(".env.example")).toBe(false);
    } finally {
      process.chdir(previous);
      log.mockRestore();
      if (directory) {
        await rm(directory, { recursive: true, force: true });
      }
    }
  }, 60_000);
});

const starters = {
  typeorm: { decorator: "@UseTypeOrm(", env: "PEOPLE_DATABASE_URL=people.sqlite", list: true },
  drizzle: { decorator: "@UseDrizzle(", env: "PEOPLE_DATABASE_URL=./people-data", list: false },
} as const;

describe("TypeORM and Drizzle scaffolds", () => {
  it.each(["typeorm", "drizzle"] as const)(
    "writes a %s connection the way the MikroORM one is written",
    async (orm) => {
      const starter = starters[orm];
      const log = vi.spyOn(console, "log").mockImplementation(() => "");
      const previous = process.cwd();
      let directory: string | undefined;
      try {
        const created = await project(`efkit-${orm}-`);
        directory = created.directory;
        const { files, scaffolder } = created;
        const add = (name: string, connection: string, existing = false) =>
          scaffold(
            scaffolder.addModule({
              name,
              spec: plain,
              adapter: "default",
              install: false,
              force: false,
              database: { orm, connection, existing },
            }),
          );
        const read = (path: string) => readFile(path, "utf8");
        const connectionFiles = ["src/infrastructure/database/database.module.ts", ".env.example"];
        const listPath = "src/infrastructure/database/connections/people.connections.ts";

        await add("user", "people");
        const database = await read("src/infrastructure/database/database.module.ts");
        expect(database).toContain(`// efkit:connection ${orm} people\n${starter.decorator}`);
        expect(database).toContain('{ name: "people" }');
        expect(await read("src/modules/user/user.module.ts")).toContain(
          "@UseLayer(UserRepository)",
        );
        expect(await read("src/app.ts")).toContain("@UseModule(DatabaseModule, { shared: true })");
        expect(await read(".env.example")).toBe(`${starter.env}\n`);
        expect(await read("src/infrastructure/database/schemas/user.schemas.ts")).toContain(
          orm === "typeorm"
            ? "export const UserSchema = new EntitySchema"
            : "export const userTable",
        );
        const repository = await read(
          "src/modules/user/infrastructure/repositories/user.repositories.ts",
        );
        expect(repository).toContain(
          orm === "typeorm"
            ? 'repository(UserSchema, "people")'
            : 'drizzleDatabase<PgliteDatabase>("people")',
        );
        const manifest = JSON.parse(await read("package.json")) as {
          dependencies: Record<string, string>;
        };
        for (const pkg of orm === "typeorm"
          ? ["@efkit/typeorm", "typeorm", "sql.js", "reflect-metadata"]
          : ["@efkit/drizzle", "drizzle-orm", "@electric-sql/pglite"]) {
          expect(manifest.dependencies[pkg]).toBeDefined();
        }
        expect(await files.exists(listPath)).toBe(starter.list);
        if (orm === "typeorm") {
          expect(await read(listPath)).toBe(
            'import { UserSchema } from "../schemas/user.schemas.js";\nimport "reflect-metadata"; // TypeORM requires it; the host initializes it.\nimport { DataSource } from "typeorm";\n\nexport function createPeopleDataSource() {\n  return new DataSource({\n    type: "sqljs",\n    location: process.env["PEOPLE_DATABASE_URL"] ?? "people.sqlite",\n    autoSave: true,\n    synchronize: true,\n    entities: [UserSchema],\n  });\n}\n',
          );
        }

        const before = await Promise.all(connectionFiles.map(read));
        await add("post", "people", true);
        expect(await Promise.all(connectionFiles.map(read))).toEqual(before);
        if (orm === "typeorm") {
          expect(await read(listPath)).toContain("entities: [UserSchema, PostSchema]");
        }
        expect(await files.exists("src/infrastructure/database/connections")).toBe(starter.list);

        await add("audit", "audit");
        const patched = await read("src/infrastructure/database/database.module.ts");
        expect(patched.match(new RegExp(`// efkit:connection ${orm} \\S+`, "g"))).toEqual([
          `// efkit:connection ${orm} people`,
          `// efkit:connection ${orm} audit`,
        ]);
        expect(await read(".env.example")).toBe(
          `${starter.env}\n${starter.env.replace("PEOPLE", "AUDIT").replace("people", "audit")}\n`,
        );
        expect(
          await Effect.runPromise(new SourceConnectionCatalog(files, pathResolver()).list(orm)),
        ).toEqual(["people", "audit"]);
      } finally {
        process.chdir(previous);
        log.mockRestore();
        if (directory) {
          await rm(directory, { recursive: true, force: true });
        }
      }
    },
  );

  it("refuses a name another ORM uses, and a colliding slug, while keeping them for their ORM", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => "");
    const previous = process.cwd();
    let directory: string | undefined;
    try {
      const created = await project("efkit-cross-orm-");
      directory = created.directory;
      const { files, scaffolder } = created;
      for (const connection of ["people", "people-a"]) {
        await scaffold(
          scaffolder.addModule({
            name: connection,
            spec: plain,
            adapter: "default",
            install: false,
            force: false,
            database: { orm: "mikro-orm", connection, existing: false },
          }),
        );
      }
      const prompter = new TerminalPrompter();
      const catalog = new SourceConnectionCatalog(files, pathResolver());
      await expect(
        resolveFlags(prompter, catalog, { database: "typeorm", connection: "people" }),
      ).rejects.toThrow('Connection "people" already uses mikro-orm');
      await expect(
        resolveFlags(prompter, catalog, { database: "drizzle", connection: "people_a" }),
      ).rejects.toThrow('Connection "people_a" collides with existing connection "people-a"');
      await expect(
        resolveFlags(prompter, catalog, { database: "mikro-orm", connection: "people-a" }),
      ).resolves.toMatchObject({ database: { connection: "people-a", existing: true } });
    } finally {
      process.chdir(previous);
      log.mockRestore();
      if (directory) {
        await rm(directory, { recursive: true, force: true });
      }
    }
  });
});
