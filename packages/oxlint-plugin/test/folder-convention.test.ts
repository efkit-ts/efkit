import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RuleTester } from "oxlint/plugins-dev";
import { afterAll, describe, it } from "vitest";
import folderConvention from "../src/rules/folder-convention.js";

RuleTester.describe = describe;
RuleTester.it = (name, fn) => it(name, fn);
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });
const aliasRoot = mkdtempSync(join(tmpdir(), "efkit-folders-"));
mkdirSync(join(aliasRoot, "src/services"), { recursive: true });
writeFileSync(join(aliasRoot, "src/services/user.service.ts"), "export class User {}");
writeFileSync(
  join(aliasRoot, "tsconfig.json"),
  JSON.stringify({
    compilerOptions: { paths: { user: ["./src/services/user.service.ts"] } },
  }),
);
afterAll(() => rmSync(aliasRoot, { recursive: true, force: true }));

tester.run("folder-convention", folderConvention, {
  valid: [
    { filename: "/project/package/src/services/user.service.ts", code: "export class User {}" },
    {
      filename: "/project/package/src/decorators/use.decorators.ts",
      code: "export function use() {}",
    },
    {
      filename: "/project/package/src/contracts/consts/status.enum.ts",
      code: "export enum Status { Ready }",
    },
    {
      filename: "/project/package/src/contracts/dtos/user.dto.ts",
      code: "export interface UserDto { id: string }",
    },
    {
      filename: "/project/package/src/contracts/abstracts/user.abstract.ts",
      code: "export abstract class User { abstract find(): void; }",
    },
    {
      filename: "/project/package/src/contracts/custom/user.custom.ts",
      code: "export type User = string",
    },
    { filename: "/project/package/src/types/user.types.ts", code: "export interface User {}" },
    { filename: "/project/package/src/lib/hash.lib.ts", code: "export function hash() {}" },
    { filename: "/project/package/src/events/user.events.ts", code: "export class Event {}" },
    { filename: "/project/package/src/provider.module.ts", code: "export class ProviderModule {}" },
    {
      filename: "/project/package/src/provider/provider.module.ts",
      code: "export class ProviderModule {}",
    },
    {
      filename: "/project/package/src/provider/services/user.service.ts",
      code: "export class User {}",
    },
    {
      filename: "/project/package/src/contracts/consts/token.ts",
      code: "export const Token = Symbol('token');",
    },
    {
      filename: "/project/app/src/contracts/consts/status.enum.ts",
      code: "export enum Status { Ready }",
      options: [{ layout: "app" }],
    },
    {
      filename: "/project/app/src/modules/orders/contracts/dtos/order.dto.ts",
      code: "export interface OrderDto { id: string }",
      options: [{ layout: "app" }],
    },
    {
      filename: "/project/package/src/index.ts",
      code: 'export { User } from "./services/user.service.js";',
    },
    {
      filename: "/project/app/src/modules/orders/services/order.service.ts",
      code: "export class Orders {}",
      options: [{ layout: "app" }],
    },
    {
      filename: "/project/app/src/infrastructure/database/database.module.ts",
      code: "export class DatabaseModule {}",
      options: [{ layout: "app" }],
    },
    {
      filename: "/project/app/src/app.ts",
      code: "export class App {}",
      options: [{ layout: "app" }],
    },
  ],
  invalid: [
    {
      filename: "/project/package/src/services/user.ts",
      code: "export class User {}",
      errors: [{ messageId: "layout" }],
    },
    {
      filename: "/project/package/src/services/user.services.ts",
      code: "export class User {}",
      errors: [{ messageId: "layout" }],
    },
    {
      filename: "/project/package/src/types/user.types.ts",
      code: "export class User {}",
      errors: [{ messageId: "typesOnly" }],
    },
    {
      filename: "/project/package/src/contracts/custom/user.custom.ts",
      code: "export function createUser() {}",
      errors: [{ messageId: "contractsOnly" }],
    },
    {
      filename: "/project/package/src/contracts/user.contracts.ts",
      code: "export type User = string",
      errors: [{ messageId: "layout" }],
    },
    {
      filename: "/project/package/src/contracts/dtos/user.dtos.ts",
      code: "export interface User {}",
      errors: [{ messageId: "layout" }],
    },
    {
      filename: "/project/package/src/contracts/dtos/status.dto.ts",
      code: "export enum Status { Ready }",
      errors: [{ messageId: "dtosOnly" }],
    },
    {
      filename: "/project/package/src/contracts/user.module.ts",
      code: "export type User = string",
      errors: [{ messageId: "layout" }],
    },
    {
      filename: "/project/package/src/contracts/consts/status.ts",
      code: "export enum Status { Ready }",
      errors: [{ messageId: "layout" }],
    },
    {
      filename: "/project/package/src/contracts/consts/user.ts",
      code: "export interface User {}",
      errors: [{ messageId: "constsOnly" }],
    },
    {
      filename: "/project/package/src/contracts/abstracts/user.abstract.ts",
      code: "export const User = 1",
      errors: [{ messageId: "abstractsOnly" }],
    },
    {
      filename: "/project/app/src/contracts/status.ts",
      code: "export const STATUS = 1",
      options: [{ layout: "app" }],
      errors: [{ messageId: "layout" }],
    },
    {
      filename: "/project/package/src/lib/adapter.lib.ts",
      code: 'import { Module } from "@efkit/core";',
      errors: [{ messageId: "libDependency" }],
    },
    {
      filename: "/project/package/src/lib/adapter.lib.ts",
      code: 'import { run } from "../services/run.service.js";',
      errors: [{ messageId: "libDependency" }],
    },
    {
      filename: "/project/package/src/lib/adapter.lib.ts",
      code: 'type Token = import("@efkit/core").Token;',
      errors: [{ messageId: "libDependency" }],
    },
    {
      filename: "/project/package/src/lib/adapter.lib.ts",
      code: 'import { run } from "#service";',
      errors: [{ messageId: "libDependency" }],
    },
    {
      filename: join(aliasRoot, "src/lib/adapter.lib.ts"),
      code: 'import { User } from "user";',
      errors: [{ messageId: "libDependency" }],
    },
    {
      filename: "/project/app/src/modules/orders/order.service.ts",
      code: "export class Order {}",
      options: [{ layout: "app" }],
      errors: [{ messageId: "layout" }],
    },
    {
      filename: "/project/app/src/infrastructure/database.module.ts",
      code: "export class DatabaseModule {}",
      options: [{ layout: "app" }],
      errors: [{ messageId: "layout" }],
    },
  ],
});
