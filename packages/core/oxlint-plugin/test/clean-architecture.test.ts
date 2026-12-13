import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { RuleTester } from "oxlint/plugins-dev";
import { afterAll, describe, it } from "vitest";
import cleanArchitecture from "../src/rules/clean-architecture.js";

RuleTester.describe = describe;
RuleTester.it = (name, fn) => it(name, fn);
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });
const filename = (layer: string) => `/project/library/src/${layer}/example.ts`;
const local = fileURLToPath(new URL("../src/infrastructure/example.ts", import.meta.url));
const core = (layer: string) =>
  fileURLToPath(new URL(`../../core/src/${layer}/example.ts`, import.meta.url));
const appPackage = (layer: string) =>
  fileURLToPath(new URL(`../../app/src/${layer}/example.ts`, import.meta.url));
const app = [{ layout: "app" }];
const moduleFile = (name: string, layer: string) =>
  `/project/app/src/modules/${name}/${layer}/example.ts`;
const aliasRoot = mkdtempSync(join(tmpdir(), "efkit-architecture-"));
mkdirSync(join(aliasRoot, "src/modules/orders/application"), { recursive: true });
mkdirSync(join(aliasRoot, "src/modules/orders/domain"), { recursive: true });
mkdirSync(join(aliasRoot, "src/modules/users"), { recursive: true });
writeFileSync(join(aliasRoot, "src/modules/orders/domain/order.ts"), "export class Order {}");
writeFileSync(join(aliasRoot, "src/modules/users/index.ts"), "export class User {}");
symlinkSync(
  join(aliasRoot, "src/modules/users"),
  join(aliasRoot, "src/modules/orders/domain/user-link"),
  "dir",
);
writeFileSync(
  join(aliasRoot, "package.json"),
  JSON.stringify({ name: "consumer-app", dependencies: { users: "*", orders: "*" } }),
);
writeFileSync(
  join(aliasRoot, "tsconfig.base.json"),
  JSON.stringify({
    compilerOptions: {
      paths: {
        users: ["./src/modules/users/index.ts"],
        "users/*": ["./src/modules/users/*"],
        orders: ["./src/modules/orders/domain/order.ts"],
        aliasedUser: ["./src/modules/orders/domain/user-link/index.ts"],
        fs: ["./src/modules/users/index.ts"],
      },
    },
  }),
);
writeFileSync(
  join(aliasRoot, "tsconfig.json"),
  JSON.stringify({ extends: "./tsconfig.base.json" }),
);
afterAll(() => rmSync(aliasRoot, { recursive: true, force: true }));
const aliasFile = join(aliasRoot, "src/modules/orders/application/example.ts");
const newLayoutAliasFile = join(aliasRoot, "src/modules/orders/services/orders.service.ts");
const baseUrlRoot = join(aliasRoot, "base-url");
mkdirSync(join(baseUrlRoot, "src/modules/orders/application"), { recursive: true });
mkdirSync(join(baseUrlRoot, "src/modules/users"), { recursive: true });
writeFileSync(join(baseUrlRoot, "src/modules/users/index.ts"), "export class User {}");
writeFileSync(
  join(baseUrlRoot, "package.json"),
  JSON.stringify({ name: "base-url-app", dependencies: { users: "*", effect: "*" } }),
);
writeFileSync(
  join(baseUrlRoot, "tsconfig.json"),
  JSON.stringify({ compilerOptions: { baseUrl: "./src/modules" } }),
);
const baseUrlFile = join(baseUrlRoot, "src/modules/orders/application/example.ts");

tester.run("clean-architecture", cleanArchitecture, {
  valid: [
    { filename: filename("domain"), code: 'import type { Entity } from "./entity";' },
    { filename: filename("application"), code: 'import { Entity } from "../domain/entity";' },
    {
      filename: filename("infrastructure"),
      code: 'import { UseCase } from "../application/use-case";',
    },
    {
      filename: filename("infrastructure"),
      code: 'import { Adapter } from "../infrastructure/adapter";',
    },
    {
      filename: "/project/library/src/index.ts",
      code: 'export { Entity } from "./domain/entity";',
    },
    {
      filename: filename("application"),
      code: 'import { LifecycleRunner } from "@efkit/core/contracts";',
      options: [{ allowedInnerImports: ["@efkit/core/contracts"] }],
    },
    {
      filename: "/project/library/test/example.ts",
      code: 'import { run } from "../src/infrastructure/main";',
    },
    { filename: filename("infrastructure"), code: "import(`../domain/entity`);" },
    { filename: filename("infrastructure"), code: 'import fs from "node:fs";' },
    { filename: core("domain"), code: 'import { Effect } from "effect";' },
    { filename: core("domain"), code: 'import * as Effect from "effect/Effect";' },
    { filename: appPackage("application"), code: 'import { Effect } from "effect";' },
    { filename: core("lib"), code: 'import { Effect } from "effect";' },
    { filename: filename("application"), code: 'import fs from "fs";' },
    { filename: filename("interface"), code: 'import type { Effect } from "effect";' },
    {
      filename: "/project/library/src/contracts.ts",
      code: 'export type { Effect } from "effect";',
    },
    {
      filename: "/project/app/src/contracts/shared.ts",
      code: 'import type { Effect } from "effect"; export type Task = Effect.Effect<string>;',
      options: app,
    },
    { filename: filename("interface"), code: "export interface Request { name: string }" },
    { filename: filename("interface"), code: "export default interface Request {}" },
    { filename: filename("interface"), code: 'export type * from "./request";' },
    {
      filename: filename("interface"),
      code: 'export type Request = import("./request").Request;',
    },
    { filename: filename("domain"), code: 'import type { Request } from "../interface/request";' },
    { filename: filename("lib"), code: 'import { helper } from "./helper";' },
    {
      filename: moduleFile("orders", "lib"),
      code: 'import { helper } from "../../../lib/helper";',
      options: app,
    },
    {
      filename: moduleFile("orders", "application"),
      code: 'import { LIMIT } from "../../../contracts/limits";',
      options: app,
    },
    {
      filename: moduleFile("orders", "application"),
      code: 'import { Order } from "../domain/order";',
      options: app,
    },
    { filename: aliasFile, code: 'import { Order } from "orders";', options: app },
    { filename: baseUrlFile, code: 'import { Effect } from "effect";', options: app },
    {
      filename: moduleFile("orders", "infrastructure"),
      code: 'import { settings } from "../../../config/settings";',
      options: app,
    },
    {
      filename: moduleFile("orders", "infrastructure"),
      code: 'import { Database } from "../../../infrastructure/database/index";',
      options: app,
    },
    {
      filename: "/project/app/src/infrastructure/cache/adapter.ts",
      code: 'import { Database } from "../database/index";',
      options: app,
    },
    {
      filename: "/project/app/src/infrastructure/database/application/service.ts",
      code: 'import { Port } from "../domain/port";',
      options: app,
    },
    {
      filename: "/project/app/src/modules/orders/services/orders.service.ts",
      code: 'import { Database } from "../../../infrastructure/database/services/database.service";',
      options: app,
    },
    {
      filename: "/project/app/src/modules/orders/services/orders.service.ts",
      code: 'import type { Order } from "../types/order.types";',
      options: app,
    },
    { filename: newLayoutAliasFile, code: 'import { Order } from "orders";', options: app },
    {
      filename: "/project/app/src/modules/orders/interface/adapter.interface.ts",
      code: "export class Adapter {}",
      options: app,
    },
    {
      filename: "/project/app/src/infrastructure/database/domain/port.ts",
      code: 'import { Service } from "../application/service";',
      options: app,
    },
    {
      filename: moduleFile("orders", "application"),
      code: 'import { Database } from "../../../infrastructure/database/index";',
      options: app,
    },
    {
      filename: "/project/app/src/app.ts",
      code: 'import { Module } from "./modules/orders/infrastructure/module";',
      options: app,
    },
    {
      filename: "/project/app/src/app.ts",
      code: 'import { Module } from "./modules/orders/index";',
      options: app,
    },
    {
      filename: "/project/app/src/app.ts",
      code: 'import { Orders } from "./modules/orders/index"; import { Users } from "./modules/users/index";',
      options: app,
    },
    {
      filename: "/project/app/src/main.ts",
      code: 'import { App } from "./app.js";',
      options: app,
    },
    {
      filename: "/project/app/src/modules/orders/index.ts",
      code: 'export { Service } from "./application/service";',
      options: app,
    },
    {
      filename: "/project/app/src/contracts/shared.ts",
      code: 'export const LIMIT = 10; export enum State { Ready = "ready" } export interface Item { id: string }',
      options: app,
    },
    {
      filename: "/project/app/src/modules/orders/services/orders.service.ts",
      code: 'import type { OrderDto } from "../../../contracts/dtos/order.dto";',
      options: app,
    },
    {
      filename: "/project/app/src/contracts/dtos/order.dto.ts",
      code: 'import type { Status } from "../consts/status.enum"; export interface OrderDto { status: Status }',
      options: app,
    },
    {
      filename: "/project/app/src/contracts/port.ts",
      code: "export abstract class Port { abstract execute(): void; }",
      options: app,
    },
  ],
  invalid: [
    {
      filename: "/project/app/src/infrastructure/database/services/database.service.ts",
      code: 'import { Order } from "../../../modules/orders/services/orders.service";',
      options: app,
      errors: [{ messageId: "moduleBoundary" }],
    },
    {
      filename: "/project/app/src/modules/orders/services/orders.service.ts",
      code: 'import type { User } from "../../users/types/user.types";',
      options: app,
      errors: [{ messageId: "moduleBoundary" }],
    },
    {
      filename: "/project/app/src/modules/orders/services/orders.service.ts",
      code: 'import("../../users/services/user.service");',
      options: app,
      errors: [{ messageId: "moduleBoundary" }],
    },
    {
      filename: newLayoutAliasFile,
      code: 'import { User } from "users";',
      options: app,
      errors: [{ messageId: "moduleBoundary" }],
    },
    {
      filename: "/project/app/src/infrastructure/orders/adapter.ts",
      code: 'import { Order } from "../../modules/orders/domain/order";',
      options: app,
      errors: [{ messageId: "moduleBoundary" }],
    },
    {
      filename: "/project/app/src/infrastructure/database/adapter.ts",
      code: 'import { Order } from "../../modules/orders/domain/order";',
      options: app,
      errors: [{ messageId: "moduleBoundary" }],
    },
    {
      filename: "/project/library/src/contracts.ts",
      code: 'export { Adapter } from "./infrastructure/adapter";',
      errors: [{ messageId: "direction" }],
    },
    {
      filename: filename("domain"),
      code: 'import { Run } from "../application/run";',
      errors: [{ messageId: "direction" }],
    },
    {
      filename: filename("application"),
      code: 'import { Database } from "../infrastructure/database";',
      errors: [{ messageId: "direction" }],
    },
    {
      filename: filename("interface"),
      code: 'import { Controller } from "../infrastructure/controller";',
      errors: [{ messageId: "typesOnly" }, { messageId: "direction" }],
    },
    {
      filename: filename("infrastructure"),
      code: 'import { Internal } from "@efkit/core/src/domain/internal";',
      errors: [{ messageId: "privateImport" }],
    },
    {
      filename: filename("infrastructure"),
      code: 'import { Other } from "../../../other/src/domain/entity";',
      errors: [{ messageId: "sourceBoundary" }],
    },
    {
      filename: filename("application"),
      code: 'import { Entity } from "../index";',
      errors: [{ messageId: "privateImport" }],
    },
    {
      filename: filename("infrastructure"),
      code: "import(moduleName);",
      errors: [{ messageId: "dynamic" }],
    },
    {
      filename: filename("application"),
      code: 'const adapter = require("../infrastructure/adapter");',
      errors: [{ messageId: "direction" }],
    },
    {
      filename: "/project/library/src/service.ts",
      code: "export class Service {}",
      errors: [{ messageId: "layout" }],
    },
    {
      filename: "/project/library/src/index.ts",
      code: 'export { EventBus } from "@efkit/events";',
      options: [{ forbiddenPackages: ["@efkit/events"] }],
      errors: [{ messageId: "forbidden" }],
    },
    {
      filename: local,
      code: 'import { plugin } from "@efkit/oxlint-plugin";',
      errors: [{ messageId: "selfImport" }],
    },
    {
      filename: local,
      code: 'import { adapter } from "unlisted-adapter";',
      errors: [{ messageId: "undeclared" }],
    },
    {
      filename: core("domain"),
      code: 'import { adapter } from "unlisted-adapter";',
      errors: [{ messageId: "undeclared" }],
    },
    {
      filename: core("domain"),
      code: 'import { adapter } from "unlisted-adapter";',
      options: [{ allowedInnerImports: ["unlisted-adapter"] }],
      errors: [{ messageId: "undeclared" }],
    },
    {
      filename: filename("domain"),
      code: 'import { hidden } from "#hidden";',
      errors: [{ messageId: "unverifiable" }],
    },
    {
      filename: filename("interface"),
      code: "export class Service {}",
      errors: [{ messageId: "typesOnly" }],
    },
    {
      filename: filename("lib"),
      code: 'import { UseModule } from "@efkit/core";',
      errors: [{ messageId: "forbidden" }],
    },
    {
      filename: filename("lib"),
      code: 'import { Entity } from "../domain/entity";',
      errors: [{ messageId: "direction" }],
    },
    {
      filename: moduleFile("orders", "application"),
      code: 'import { User } from "../../users/domain/user";',
      options: app,
      errors: [{ messageId: "moduleBoundary" }],
    },
    {
      filename: moduleFile("orders", "infrastructure"),
      code: 'export { User } from "../../users/domain/user";',
      options: app,
      errors: [{ messageId: "moduleBoundary" }],
    },
    {
      filename: moduleFile("orders", "interface"),
      code: 'export type User = import("../../users/interface/user").User;',
      options: app,
      errors: [{ messageId: "moduleBoundary" }],
    },
    {
      filename: moduleFile("orders", "application"),
      code: 'import type { User } from "../../users/interface/user";',
      options: app,
      errors: [{ messageId: "moduleBoundary" }],
    },
    {
      filename: moduleFile("orders", "infrastructure"),
      code: 'import("../../users/infrastructure/adapter");',
      options: app,
      errors: [{ messageId: "moduleBoundary" }],
    },
    {
      filename: moduleFile("orders", "infrastructure"),
      code: 'require("../../users");',
      options: app,
      errors: [{ messageId: "moduleBoundary" }],
    },
    {
      filename: moduleFile("orders", "application"),
      code: 'import { User } from "#users";',
      options: app,
      errors: [{ messageId: "unverifiable" }],
    },
    {
      filename: aliasFile,
      code: 'import { User } from "users";',
      options: app,
      errors: [{ messageId: "moduleBoundary" }],
    },
    {
      filename: aliasFile,
      code: 'import { User } from "users/index";',
      options: app,
      errors: [{ messageId: "moduleBoundary" }],
    },
    {
      filename: baseUrlFile,
      code: 'import { User } from "users/index";',
      options: app,
      errors: [{ messageId: "moduleBoundary" }],
    },
    {
      filename: aliasFile,
      code: 'import fs from "fs";',
      options: app,
      errors: [{ messageId: "moduleBoundary" }],
    },
    {
      filename: aliasFile,
      code: 'type User = import("users").User;',
      options: app,
      errors: [{ messageId: "moduleBoundary" }],
    },
    {
      filename: aliasFile,
      code: 'import { User } from "../domain/user-link/index.js";',
      options: app,
      errors: [{ messageId: "moduleBoundary" }],
    },
    {
      filename: aliasFile,
      code: 'import { User } from "aliasedUser";',
      options: app,
      errors: [{ messageId: "moduleBoundary" }],
    },
    {
      filename: "/project/app/src/config/settings.ts",
      code: 'import { User } from "../modules/users/domain/user";',
      options: app,
      errors: [{ messageId: "moduleBoundary" }],
    },
    {
      filename: moduleFile("orders", "infrastructure"),
      code: 'import { app } from "../../../app";',
      options: app,
      errors: [{ messageId: "moduleBoundary" }],
    },
    {
      filename: "/project/app/src/contracts/shared.ts",
      code: "export const value = createValue();",
      options: app,
      errors: [{ messageId: "contractsOnly" }],
    },
    {
      filename: "/project/app/src/contracts/shared.ts",
      code: "export function run() {}",
      options: app,
      errors: [{ messageId: "contractsOnly" }],
    },
    {
      filename: "/project/app/src/contracts/shared.ts",
      code: "export abstract class Port { run() {} }",
      options: app,
      errors: [{ messageId: "contractsOnly" }],
    },
    {
      filename: "/project/app/src/contracts/shared.ts",
      code: 'export { helper } from "../lib/helper";',
      options: app,
      errors: [{ messageId: "direction" }],
    },
    {
      filename: "/project/app/src/modules/orders/index.ts",
      code: 'export { User } from "../users/domain/user";',
      options: app,
      errors: [{ messageId: "moduleBoundary" }],
    },
    {
      filename: "/project/app/src/index.ts",
      code: 'export { User } from "./modules/users/domain/user";',
      options: app,
      errors: [{ messageId: "moduleBoundary" }],
    },
    {
      filename: moduleFile("orders", "lib"),
      code: 'import { helper } from "../../users/lib/helper";',
      options: app,
      errors: [{ messageId: "direction" }],
    },
    {
      filename: "/project/app/src/application/service.ts",
      code: "export class Service {}",
      options: app,
      errors: [{ messageId: "layout" }],
    },
  ],
});
