import plugin, { defineArchitecture } from "@efkit/oxlint-plugin";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { RuleTester } from "oxlint/plugins-dev";
import { afterAll, describe, expect, it } from "vitest";
import {
  appArchitecture,
  appBoundaries,
  basicModular,
  cleanModules,
  packageArchitecture,
  uiArchitecture,
} from "../architecture.js";

RuleTester.describe = describe;
RuleTester.it = it;
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });
const root = mkdtempSync(join(tmpdir(), "efkit-policy-"));
for (const path of [
  "code/domain",
  "code/adapters",
  "src/modules/orders/domain",
  "src/modules/users/domain",
  "src/modules/shop/components",
  "src/modules/shop/services",
  "src/modules/other/services",
  "src/lib",
]) {
  mkdirSync(join(root, path), { recursive: true });
}
writeFileSync(join(root, "code/domain/entity.ts"), "export class Entity {}");
writeFileSync(join(root, "code/adapters/sql.ts"), "export class Sql {}");
writeFileSync(join(root, "src/modules/users/domain/user.ts"), "export class User {}");
symlinkSync(
  join(root, "src/modules/users/domain"),
  join(root, "src/modules/orders/domain/user-link"),
  "dir",
);
writeFileSync(join(root, "src/modules/shop/components/cart.tsx"), "export const Cart = 1;");
mkdirSync(join(root, "src/assets"), { recursive: true });
writeFileSync(join(root, "src/assets/logo.svg"), "<svg />");
writeFileSync(join(root, "src/modules/shop/services/cart.service.ts"), "export class Cart {}");
writeFileSync(join(root, "src/modules/other/services/other.service.ts"), "export class Other {}");
mkdirSync(join(root, "src/modules/orders/services"), { recursive: true });
mkdirSync(join(root, "src/modules/orders/client/services"), { recursive: true });
mkdirSync(join(root, "src/modules/orders/pages"), { recursive: true });
writeFileSync(join(root, "src/modules/orders/domain/order.entity.ts"), "export class Order {}");
writeFileSync(
  join(root, "src/modules/orders/services/order.app.service.ts"),
  "export class OrderAppService {}",
);
writeFileSync(
  join(root, "src/modules/orders/client/services/order.service.ts"),
  "export class OrderClient {}",
);
mkdirSync(join(root, "provider/src"), { recursive: true });
writeFileSync(join(root, "provider/src/index.ts"), "export class Provider {}");
writeFileSync(
  join(root, "provider/package.json"),
  JSON.stringify({
    name: "provider",
    exports: { ".": "./dist/index.js" },
  }),
);
writeFileSync(
  join(root, "package.json"),
  JSON.stringify({
    name: "consumer",
    dependencies: {
      effect: "*",
      "@efkit/core": "*",
      "@efkit/ui-platform-react": "*",
      "@efkit/ui-platform-ripple": "*",
      "@mikro-orm/core": "*",
      provider: "*",
      react: "*",
      "react-dom": "*",
      ripple: "*",
    },
    devDependencies: { vitest: "*" },
  }),
);
writeFileSync(
  join(root, "tsconfig.json"),
  JSON.stringify({
    compilerOptions: {
      paths: {
        adapter: ["./code/adapters/sql.ts"],
        "@assets/*": ["./src/assets/*"],
        user: ["./src/modules/users/domain/user.ts"],
        fs: ["./src/modules/users/domain/user.ts"],
        provider: ["./provider/src/index.ts"],
        hidden: ["./provider/src/index.ts"],
      },
    },
  }),
);
afterAll(() => rmSync(root, { recursive: true, force: true }));
const file = (path: string) => join(root, path);
const custom = defineArchitecture(() => ({
  root: "code",
  locations: { allow: ["domain/**", "adapters/**"] },
  dependencies: [{ from: "domain/**", allow: ["domain/**"] }],
}));
const app = appArchitecture();
const ui = uiArchitecture("ripple");
const react = uiArchitecture("react");
const basic = basicModular();
const disabled = appArchitecture({
  locations: false,
  naming: false,
  declarations: false,
  dependencies: false,
  imports: false,
});

const architecture = plugin.rules.architecture;
if (architecture === undefined) {
  throw new Error("Missing architecture rule");
}

tester.run("architecture", architecture, {
  valid: [
    { filename: file("src/unrestricted.ts"), code: "import(name); export function run() {}" },
    {
      filename: file("src/services/application-runtime.ts"),
      code: "export class ApplicationRuntime {}",
      options: [packageArchitecture()],
    },
    {
      filename: file("src/decorators/use-layer.ts"),
      code: "export function UseLayer() {}",
      options: [packageArchitecture()],
    },
    {
      filename: file("src/contracts/abstracts/repository.ts"),
      code: "export abstract class Repository { abstract find(): void; }",
      options: [packageArchitecture()],
    },
    {
      filename: file("code/domain/run.ts"),
      code: 'import { Entity } from "./entity";',
      options: [custom],
    },
    {
      filename: file("code/domain/run.ts"),
      code: 'import type { Entity } from "./entity";',
      options: [JSON.parse(JSON.stringify(custom))],
    },
    {
      filename: file("code/ignored.ts"),
      code: "export class Ignored {}",
      options: [{ ...custom, ignore: ["ignored.ts"] }],
    },
    {
      filename: file("src/modules/orders/services/order.ts"),
      code: 'import { User } from "user";',
      options: [disabled],
    },
    {
      filename: file("src/modules/orders/application/services/order.service.ts"),
      code: 'import type { Order } from "../../domain/types/order.types";',
      options: [app],
    },
    {
      filename: file("src/infrastructure/database/services/database.service.ts"),
      code: 'import { Cache } from "../../cache/services/cache.service";',
      options: [app],
    },
    {
      filename: file("src/modules/orders/infrastructure/services/database.service.ts"),
      code: 'import { Database } from "../../../../infrastructure/database/services/database.service";',
      options: [app],
    },
    {
      filename: file("src/contracts/consts/limit.ts"),
      code: "export const LIMIT = 10;",
      options: [app],
    },
    {
      filename: file("src/contracts/consts/state.enum.ts"),
      code: "export enum State { Ready }",
      options: [app],
    },
    {
      filename: file("src/contracts/dtos/order.dto.ts"),
      code: 'import { type Effect } from "effect"; export type Order = Effect.Effect<string>;',
      options: [app],
    },
    {
      filename: file("src/index.ts"),
      code: 'export { Order } from "./services/order.service";',
      options: [packageArchitecture()],
    },
    {
      filename: file("src/lib/adapter.lib.ts"),
      code: 'import type { Value } from "../types/value.types";',
      options: [packageArchitecture()],
    },
    {
      filename: file("src/services/check.service.ts"),
      code: 'import fs from "node:fs"; import { Effect } from "effect";',
      options: [packageArchitecture()],
    },
    {
      filename: file("src/services/check.service.ts"),
      code: 'import { Provider } from "provider";',
      options: [packageArchitecture()],
    },
    {
      filename: file("src/services/check.service.ts"),
      code: 'import { it } from "vitest";',
      options: [{ imports: { declaredDependencies: true, bundledDependencies: ["vitest"] } }],
    },
    {
      filename: file("src/app.ts"),
      code: 'import { files } from "virtual:efkit/assets";',
      options: [appArchitecture()],
    },
    {
      filename: file("src/types/symbol.types.ts"),
      code: "declare const brand: unique symbol; export type Branded = { [brand]: string };",
      options: [packageArchitecture()],
    },
    {
      filename: file("src/modules/orders/domain/services/order.service.ts"),
      code: 'import { Effect } from "effect";',
      options: [appArchitecture({ imports: false })],
    },
    {
      // The renderer's own kinds use the module's other kinds and the renderer.
      filename: file("src/modules/shop/pages/shop.pages.ts"),
      code: 'import { Cart } from "../services/cart.service"; import { mount } from "ripple";',
      options: [ui],
    },
    {
      // A plain kind uses Efkit and Effect, just not the renderer.
      filename: file("src/modules/shop/services/total.service.ts"),
      code: 'import { Effect } from "effect"; import { Cart } from "./cart.service";',
      options: [ui],
    },
    {
      // What several modules use sits in src/shared, under the same names as a module's kinds.
      filename: file("src/modules/shop/services/total.service.ts"),
      code: 'import { Money } from "../../../shared/lib/money.lib";',
      options: [ui],
    },
    {
      // A React component uses React and the React runtime's packages.
      filename: file("src/modules/shop/components/cart.tsx"),
      code: 'import { useState } from "react"; import { useDispatcher } from "@efkit/ui-platform-react/hydration";',
      options: [react],
    },
    {
      // A page's handler is a React UI kind too: it names its component's file.
      filename: file("src/modules/shop/pages/shop.pages.ts"),
      code: 'import { Cart } from "../components/cart";',
      options: [react],
    },
    {
      // A layout uses the router the runtime re-exports.
      filename: file("src/modules/shop/layouts/shop.layouts.ts"),
      code: 'import { useRouter } from "@efkit/ui-platform-react/router";',
      options: [react],
    },
    {
      // A component places an image by its address, as Vite's `?url` names it.
      filename: file("src/modules/shop/components/cart.tsx"),
      code: 'import logo from "@assets/logo.svg?url"; export const Cart = logo;',
      options: [react],
    },
    {
      filename: file("src/modules/orders/domain/order.entity.ts"),
      code: 'import { Entity } from "@mikro-orm/core"; export class Order {}',
      options: [basic],
    },
    {
      filename: file("src/modules/orders/domain/order.repository.ts"),
      code: 'import { EntityManager } from "@mikro-orm/core"; export class OrderRepository { constructor(private readonly em: EntityManager) {} }',
      options: [basic],
    },
    {
      filename: file("src/modules/orders/domain/order.service.ts"),
      code: 'import { Effect } from "effect"; import { Order } from "./order.entity"; export class OrderService { run() { return Effect.succeed(Order); } }',
      options: [basic],
    },
    {
      filename: file("src/modules/orders/handlers/order.handlers.ts"),
      code: 'import { OrderService } from "../domain/order.service"; import { OrderAppService } from "../services/order.app.service"; export class OrderHandler { constructor(private readonly domain: OrderService, private readonly app: OrderAppService) {} }',
      options: [basic],
    },
    {
      filename: file("src/modules/orders/pages/order.pages.ts"),
      code: 'import { OrderClient } from "../client/services/order.service"; export class OrderPage { client = OrderClient; }',
      options: [basic],
    },
    {
      filename: file("src/modules/orders/client/services/order.service.ts"),
      code: 'import { Money } from "../../../../shared/lib/money.lib"; export class OrderClient { money = Money; }',
      options: [basic],
    },
  ],
  invalid: [
    {
      filename: file("src/modules/orders/domain/order.service.ts"),
      code: 'import { OrderAppService } from "../services/order.app.service"; export class OrderService { app = OrderAppService; }',
      options: [basic],
      errors: [{ messageId: "dependency" }],
    },
    {
      filename: file("src/modules/orders/domain/order.service.ts"),
      code: 'import { OrderClient } from "../client/services/order.service"; export class OrderService { client = OrderClient; }',
      options: [basic],
      errors: [{ messageId: "dependency" }],
    },
    {
      filename: file("src/modules/orders/domain/order.service.ts"),
      code: 'import { User } from "../../users/domain/user"; export class OrderService { user = User; }',
      options: [basic],
      errors: [{ messageId: "dependency" }],
    },
    {
      filename: file("src/modules/orders/services/order.app.service.ts"),
      code: 'import { OrderClient } from "../client/services/order.service"; export class OrderAppService { client = OrderClient; }',
      options: [basic],
      errors: [{ messageId: "dependency" }],
    },
    {
      filename: file("src/modules/orders/domain/sub/order.entity.ts"),
      code: "export class Order {}",
      options: [basic],
      errors: [{ messageId: "location" }],
    },
    {
      filename: file("src/modules/orders/domain/order.ts"),
      code: "export class Order {}",
      options: [basic],
      errors: [
        { messageId: "naming" },
        { messageId: "naming" },
        { messageId: "naming" },
        { messageId: "naming" },
      ],
    },
    {
      // Shared code serves the modules; it does not depend on one.
      filename: file("src/shared/lib/money.lib.ts"),
      code: 'import { Cart } from "../../modules/shop/services/cart.service";',
      options: [ui],
      errors: [{ messageId: "dependency" }],
    },
    {
      filename: file("src/modules/shop/services/total.service.ts"),
      code: 'import { Cart } from "../components/cart";',
      options: [ui],
      errors: [{ messageId: "dependency" }],
    },
    {
      filename: file("src/modules/shop/services/total.service.ts"),
      code: 'import { track } from "ripple";',
      options: [ui],
      errors: [{ messageId: "import" }],
    },
    {
      filename: file("src/modules/shop/actions/total.actions.ts"),
      code: 'import { Platform } from "@efkit/ui-platform-ripple";',
      options: [ui],
      errors: [{ messageId: "import" }],
    },
    {
      filename: file("src/modules/shop/pages/shop.pages.ts"),
      code: 'import { Other } from "../../other/services/other.service";',
      options: [ui],
      errors: [{ messageId: "dependency" }],
    },
    {
      // A plain kind of a React application imports neither React nor the runtime's packages.
      filename: file("src/modules/shop/services/total.service.ts"),
      code: 'import { useState } from "react";',
      options: [react],
      errors: [{ messageId: "import" }],
    },
    {
      // One folder per kind: a kind does not nest.
      filename: file("src/modules/shop/components/forms/field.tsx"),
      code: "export const Field = 1;",
      options: [ui],
      errors: [{ messageId: "location" }],
    },
    {
      filename: file("code/run.ts"),
      code: "export class Run {}",
      options: [custom],
      errors: [{ messageId: "location" }],
    },
    {
      filename: file("code/domain/run.ts"),
      code: 'import { Sql } from "../adapters/sql";',
      options: [custom],
      errors: [{ messageId: "dependency" }],
    },
    {
      filename: file("code/domain/run.ts"),
      code: 'import { Sql } from "adapter";',
      options: [custom],
      errors: [{ messageId: "dependency" }],
    },
    {
      filename: file("src/modules/orders/application/services/order.service.ts"),
      code: 'import type { User } from "../../../users/domain/user";',
      options: [app],
      errors: [{ messageId: "dependency" }],
    },
    {
      filename: file("src/modules/orders/application/services/order.service.ts"),
      code: 'type User = import("user").User;',
      options: [app],
      errors: [{ messageId: "dependency" }],
    },
    {
      filename: file("src/modules/orders/domain/services/order.service.ts"),
      code: 'export { User } from "../user-link/user.js";',
      options: [app],
      errors: [{ messageId: "dependency" }],
    },
    {
      filename: file("src/modules/orders/presentation/handlers/order.handlers.ts"),
      code: 'import("user");',
      options: [app],
      errors: [{ messageId: "dependency" }],
    },
    {
      filename: file("src/modules/orders/presentation/handlers/order.handlers.ts"),
      code: 'require("user");',
      options: [app],
      errors: [{ messageId: "dependency" }],
    },
    {
      filename: file("src/modules/orders/presentation/handlers/order.handlers.ts"),
      code: 'import fs from "fs";',
      options: [app],
      errors: [{ messageId: "dependency" }],
    },
    {
      filename: file("src/modules/orders/application/services/order.service.ts"),
      code: 'import { Database } from "../../infrastructure/services/database.service";',
      options: [app],
      errors: [{ messageId: "dependency" }],
    },
    {
      filename: file("src/modules/orders/application/services/order.service.ts"),
      code: 'import { Database } from "../../../../infrastructure/database/services/database.service";',
      options: [app],
      errors: [{ messageId: "dependency" }],
    },
    {
      filename: file("src/infrastructure/database/services/database.service.ts"),
      code: 'import { Order } from "../../../modules/orders/domain/order";',
      options: [app],
      errors: [{ messageId: "dependency" }],
    },
    {
      filename: file("src/modules/orders/services/order.service.ts"),
      code: "export class Order {}",
      options: [app],
      errors: [{ messageId: "location" }],
    },
    {
      filename: file("src/modules/orders/domain/services/order.ts"),
      code: "export class Order {}",
      options: [app],
      errors: [{ messageId: "naming" }],
    },
    {
      filename: file("src/modules/orders/domain/services/order.service.ts"),
      code: 'import { Effect } from "effect";',
      options: [app],
      errors: [{ messageId: "import" }],
    },
    {
      filename: file("src/contracts/consts/state.ts"),
      code: "export enum State { Ready }",
      options: [app],
      errors: [{ messageId: "naming" }],
    },
    {
      filename: file("src/contracts/dtos/order.dto.ts"),
      code: "export function create() {}",
      options: [app],
      errors: [{ messageId: "declaration" }, { messageId: "declaration" }],
    },
    {
      filename: file("src/contracts/consts/limit.ts"),
      code: "export const LIMIT = getLimit();",
      options: [app],
      errors: [{ messageId: "executable" }],
    },
    {
      filename: file("src/types/order.types.ts"),
      code: 'import { Effect } from "effect"; export type Order = string;',
      options: [packageArchitecture()],
      errors: [{ messageId: "typeImport" }],
    },
    {
      filename: file("src/lib/adapter.lib.ts"),
      code: 'type Module = import("@efkit/core").ModuleClass;',
      options: [packageArchitecture()],
      errors: [{ messageId: "import" }],
    },
    {
      filename: file("src/lib/adapter.lib.ts"),
      code: 'import { Value } from "../types/value.types";',
      options: [packageArchitecture()],
      errors: [{ messageId: "dependency" }],
    },
    {
      filename: file("src/services/check.service.ts"),
      code: 'import { it } from "vitest";',
      options: [packageArchitecture()],
      errors: [{ messageId: "undeclared" }],
    },
    {
      filename: file("src/services/check.service.ts"),
      code: 'import { it } from "vitest";',
      options: [{ imports: { declaredDependencies: true, bundledDependencies: ["other"] } }],
      errors: [{ messageId: "undeclared" }],
    },
    {
      filename: file("src/services/check.service.ts"),
      code: 'export { Module } from "@efkit/core/src/module";',
      options: [packageArchitecture()],
      errors: [{ messageId: "import" }],
    },
    {
      filename: file("src/services/check.service.ts"),
      code: 'import { Service } from "consumer";',
      options: [packageArchitecture()],
      errors: [{ messageId: "selfImport" }],
    },
    {
      filename: file("src/services/check.service.ts"),
      code: 'import("#unknown");',
      options: [packageArchitecture()],
      errors: [{ messageId: "unresolved" }],
    },
    {
      filename: file("src/services/check.service.ts"),
      code: "import(name);",
      options: [packageArchitecture()],
      errors: [{ messageId: "dynamic" }],
    },
    {
      filename: file("src/services/check.service.ts"),
      code: 'import { Other } from "../../../other/src/other";',
      options: [packageArchitecture()],
      errors: [{ messageId: "outsideRoot" }],
    },
    {
      filename: file("src/services/check.service.ts"),
      code: 'import { Provider } from "hidden";',
      options: [packageArchitecture()],
      errors: [{ messageId: "outsideRoot" }],
    },
    {
      filename: file("src/infrastructure/database/check.ts"),
      code: "export class Check {}",
      options: [app],
      errors: [{ messageId: "naming" }],
    },
    {
      filename: file("src/index.ts"),
      code: 'export { User } from "./modules/users/domain/user";',
      options: [app],
      errors: [{ messageId: "location" }],
    },
    {
      filename: file("src/contracts/dtos/nested/order.ts"),
      code: "export type Order = string;",
      options: [app],
      errors: [{ messageId: "naming" }],
    },
    {
      filename: file("code/domain/run.ts"),
      code: 'import { Sql } from "../adapters/sql";',
      options: [
        {
          root: "code",
          dependencies: [
            { from: "**", allow: ["**"] },
            { from: "domain/**", deny: ["adapters/**"] },
          ],
        },
      ],
      errors: [{ messageId: "dependency" }],
    },
  ],
});

describe("declarative configuration", () => {
  it("rejects unresolved captures and executable configuration", () => {
    expect(() =>
      defineArchitecture({
        dependencies: [{ from: "domain/**", allow: ["{missing}/**"] }],
      }),
    ).toThrow("Unknown architecture capture");
    expect(() =>
      Reflect.apply(defineArchitecture, undefined, [
        () => ({
          root: "src",
          naming: [() => true],
        }),
      ]),
    ).toThrow("only JSON values");
  });

  it("presets can be serialized and independently disabled", () => {
    expect(JSON.parse(JSON.stringify(app))).toEqual(app);
    expect(disabled).toMatchObject({
      locations: false,
      naming: false,
      declarations: false,
      dependencies: false,
      imports: false,
    });
    expect(appBoundaries().locations).toBeUndefined();
    expect(cleanModules().naming).toBeUndefined();
  });

  it("enforces the same policy from a real JSON Oxlint configuration", () => {
    const config = file("policy.json");
    const source = file("code/domain/consumer.ts");
    writeFileSync(
      config,
      JSON.stringify({
        jsPlugins: [
          {
            name: "efkit",
            specifier: fileURLToPath(import.meta.resolve("@efkit/oxlint-plugin")),
          },
        ],
        rules: { "efkit/architecture": ["error", custom] },
      }),
    );
    const lint = () =>
      spawnSync(
        process.execPath,
        [
          fileURLToPath(new URL("../../../../node_modules/oxlint/bin/oxlint", import.meta.url)),
          "--config",
          config,
          source,
        ],
        { cwd: root, encoding: "utf8", timeout: 10000 },
      );
    writeFileSync(source, 'import { Sql } from "../adapters/sql"; export { Sql };');
    const rejected = lint();
    expect(rejected.error).toBeUndefined();
    expect(rejected.status).toBe(1);
    expect(rejected.stdout + rejected.stderr).toContain("must not depend");
    writeFileSync(source, 'import { Entity } from "./entity"; export { Entity };');
    const accepted = lint();
    expect(accepted.error).toBeUndefined();
    expect(accepted.status).toBe(0);
  });
});
