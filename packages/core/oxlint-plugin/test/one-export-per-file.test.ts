import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";
import oneExportPerFile from "../src/rules/one-export-per-file.js";

RuleTester.describe = describe;
RuleTester.it = (name, fn) => it(name, fn);

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

tester.run("one-export-per-file", oneExportPerFile, {
  valid: [
    {
      code: 'export { first, second } from "./source";',
      options: [{ allowBarrelFiles: true }],
    },
    {
      code: 'import type { Options } from "./types"; interface Result {} export { Options, Result }; export { first, second } from "./source";',
      options: [{ allowBarrelFiles: true }],
    },
    "const internal = 1;",
    "export const value = 1;",
    "export default class Service {}",
    "export interface Options {} export type Result = string; export const value = 1;",
    'export type { Options, Result } from "./types"; export { service } from "./service";',
    'export { type Options, type Result, service } from "./service";',
    'export type * from "./types"; export default 1;',
    "export { Options, Result, value }; interface Options {} type Result = string; const value = 1;",
    'import type { Options } from "./types"; export { Options }; export const value = 1;',
    'import { type Options } from "./types"; export { Options }; export const value = 1;',
    'import type * as Types from "./types"; export { Types }; export default 1;',
    "export default interface Options {} export const value = 1;",
    "interface Options {} export default Options; export const value = 1;",
    "export function read(value: string): string; export function read(value: string) { return value; }",
    "export namespace Services { export const first = 1; export const second = 2; }",
    "export const { value = 1 } = {};",
    'export * as services from "./services";',
    "export interface Service {} export class Service {}",
    "interface Service {} class Service {} export { Service };",
  ],
  invalid: [
    {
      name: "barrel option does not exempt implementations",
      code: "export const first = 1; export const second = 2;",
      options: [{ allowBarrelFiles: true }],
      errors: [{ messageId: "multipleValueExports", data: { name: "second" } }],
    },
    {
      name: "re-exports mixed with an implementation are not a pure barrel",
      code: 'export { first, second } from "./source"; export class Third {}',
      options: [{ allowBarrelFiles: true }],
      errors: [
        { messageId: "multipleValueExports", data: { name: "second" } },
        { messageId: "multipleValueExports", data: { name: "Third" } },
      ],
    },
    {
      name: "barrel option does not allow unverifiable wildcard exports",
      code: 'export * from "./source";',
      options: [{ allowBarrelFiles: true }],
      errors: [{ messageId: "wildcardExport" }],
    },
    {
      name: "distinct declarations",
      code: "export function first() {} export class Second {}",
      errors: [{ messageId: "multipleValueExports", data: { name: "Second" } }],
    },
    {
      name: "default and named exports",
      code: "export const first = 1; export default 2;",
      errors: [{ messageId: "multipleValueExports", data: { name: "default" } }],
    },
    {
      name: "multiple bindings in one declaration",
      code: "export const first = 1, second = 2;",
      errors: [{ messageId: "multipleValueExports", data: { name: "second" } }],
    },
    {
      name: "nested destructuring",
      code: "export const { first, nested: [second, ...rest] } = source;",
      errors: [
        { messageId: "multipleValueExports", data: { name: "second" } },
        { messageId: "multipleValueExports", data: { name: "rest" } },
      ],
    },
    {
      name: "barrel re-exports count individually",
      code: 'export { first, second } from "./source";',
      errors: [{ messageId: "multipleValueExports", data: { name: "second" } }],
    },
    {
      name: "type-only re-exports do not hide value exports",
      code: 'export { type Options, first, type Result, second } from "./source";',
      errors: [{ messageId: "multipleValueExports", data: { name: "second" } }],
    },
    {
      name: "aliases of the same value are separate exports",
      code: "const value = 1; type Options = {}; export { Options, value, value as alias };",
      errors: [{ messageId: "multipleValueExports", data: { name: "alias" } }],
    },
    {
      name: "a value exported both by name and as default counts twice",
      code: "const value = 1; export { value }; export default value;",
      errors: [{ messageId: "multipleValueExports", data: { name: "default" } }],
    },
    {
      name: "enums and namespaces are value exports",
      code: "export enum Kind { One } export namespace Services {}",
      errors: [{ messageId: "multipleValueExports", data: { name: "Services" } }],
    },
    {
      name: "declaration merging does not make a class type-only",
      code: "interface Service {} class Service {} export { Service }; export const second = 2;",
      errors: [{ messageId: "multipleValueExports", data: { name: "second" } }],
    },
    {
      name: "namespace re-exports count",
      code: 'export * as first from "./first"; export * as second from "./second";',
      errors: [{ messageId: "multipleValueExports", data: { name: "second" } }],
    },
    {
      name: "string-literal export names",
      code: 'const first = 1, second = 2; export { first, second as "public-name" };',
      errors: [{ messageId: "multipleValueExports", data: { name: "public-name" } }],
    },
    {
      name: "wildcard exports cannot guarantee a single value",
      code: 'export * from "./source";',
      errors: [{ messageId: "wildcardExport" }],
    },
  ],
});
