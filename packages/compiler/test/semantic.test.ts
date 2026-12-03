import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isClassDeclaration, isConstructorDeclaration, isTypeReferenceNode } from "tsrs/ast";
import { API, SymbolFlags } from "tsrs/sync";
import { describe, expect, it } from "vitest";
import { analyze } from "../src/compiler/tsrs-analyzer.js";

describe("tsrs constructor analysis", () => {
  it("distinguishes imported class aliases from erased interfaces", () => {
    using api = new API({ cwd: process.cwd() });
    const config = fileURLToPath(new URL("../../../tsconfig.json", import.meta.url));
    const snapshot = api.createSnapshot({ openProjects: [config] });
    const project = snapshot.getConfiguredProject(config);
    if (!project) {
      throw new Error("Missing compiler project");
    }
    const source = project.program.getSourceFile(
      fileURLToPath(new URL("./fixtures/proof.ts", import.meta.url)),
    );
    if (!source) {
      throw new Error("Missing fixture source");
    }
    const kinds: boolean[] = [];
    for (const statement of source.statements) {
      if (!isClassDeclaration(statement)) {
        continue;
      }
      const constructor = statement.members.find(isConstructorDeclaration);
      const type = constructor?.parameters[0]?.type;
      if (!type || !isTypeReferenceNode(type)) {
        throw new Error("Missing constructor type");
      }
      let symbol = project.checker.getSymbolAtLocation(type.typeName);
      if (!symbol) {
        throw new Error("Missing constructor symbol");
      }
      if (symbol.flags & SymbolFlags.Alias) {
        symbol = project.checker.getAliasedSymbol(symbol);
      }
      kinds.push(Boolean(symbol.flags & SymbolFlags.Class));
    }
    expect(kinds).toEqual([true, false]);
  });
});

describe("tsrs serviceKey analysis", () => {
  it("returns each class's direct tokens, call-site edits and deferred diagnostics", () => {
    using api = new API({ cwd: process.cwd() });
    const file = realpathSync(
      fileURLToPath(new URL("./fixtures/service-keys.ts", import.meta.url)),
    );
    const entries = analyze(
      api,
      fileURLToPath(new URL("./fixtures/tsconfig.json", import.meta.url)),
    ).get(file);
    if (!entries) {
      throw new Error("Missing fixture analysis");
    }
    const source = readFileSync(file, "utf8");
    const lineAt = (position: number): number => source.slice(0, position).split("\n").length;
    /** Every fixture line that contains `text`. */
    const lines = (text: string): number[] =>
      source.split("\n").flatMap((line, index) => (line.includes(text) ? [index + 1] : []));
    /** The n-th fixture line that contains `text`. */
    const line = (text: string, nth = 1): number => {
      const found = lines(text)[nth - 1];
      if (!found) {
        throw new Error(`Missing fixture line ${nth}: ${text}`);
      }
      return found;
    };
    const byName = new Map(entries.map((entry) => [entry.name, entry]));
    /** A class's service access with offsets turned into fixture lines. */
    const access = (name: string) => {
      const services = byName.get(name)?.services;
      if (!services) {
        throw new Error(`${name} has no service access`);
      }
      const { tokens, calls, hoists, error } = services;
      return {
        tokens,
        calls: calls.map(({ position, hoisted }) => ({ line: lineAt(position), hoisted })),
        hoists: hoists.map(lineAt),
        ...(error ? { error: error.replace(`${file}:`, "") } : {}),
      };
    };

    expect(entries.map(({ name }) => name)).toEqual([
      "Plain",
      "PaymentService",
      "OrderService",
      "Shadowed",
      "Outer",
      "Inner",
      "AliasedToken",
      "LocalToken",
      "LocalService",
      "Nested",
    ]);
    // Constructor analysis is unchanged: no fixture class declares a constructor.
    for (const entry of entries) {
      expect({ tokens: entry.tokens, error: entry.error }).toEqual({
        tokens: [],
        error: undefined,
      });
    }

    // Direct, aliased and namespace imports and a local re-export resolve to one export; a
    // repeated token is one fact.
    expect(access("PaymentService")).toEqual({
      tokens: ["GatewayService", "Repository"],
      calls: [
        { line: line("const gateway = yield* serviceKey(GatewayService)", 1), hoisted: false },
        { line: line("yield* serviceKey(GatewayService);", 2), hoisted: false },
        { line: line("yield* resolve(Repository);"), hoisted: false },
        { line: line("yield* Core.serviceKey(GatewayService);"), hoisted: false },
        { line: line("yield* lookup(Tokens.Repository);"), hoisted: false },
      ],
      hoists: [],
    });
    // The method body and an arrow function read `this`; a nested function and an
    // `Effect.gen` callback read a receiver hoisted to the top of the method body.
    expect(access("OrderService")).toEqual({
      tokens: ["GatewayService", "Repository"],
      calls: [
        { line: line("const gateway = yield* serviceKey(GatewayService)", 2), hoisted: false },
        { line: line("const read = () => serviceKey(Repository);"), hoisted: false },
        { line: line("function nested() {") + 1, hoisted: true },
        { line: line("return (yield* serviceKey(GatewayService)).send(id);"), hoisted: true },
      ],
      hoists: [line("*place(id: string) {") + 1],
    });
    // A nested class declaration owns the calls in its body.
    expect(access("Inner")).toEqual({
      tokens: ["Repository"],
      calls: [{ line: line("return (yield* serviceKey(Repository)).read();"), hoisted: false }],
      hoists: [],
    });
    // Deferred diagnostics: a non-class token, a method-local class and a shadowed name.
    expect(access("AliasedToken")).toEqual({
      tokens: [],
      calls: [{ line: line("return yield* serviceKey(aliased);"), hoisted: false }],
      hoists: [],
      error: `${line("return yield* serviceKey(aliased);")}: serviceKey requires a class or abstract class token; use a factory provider`,
    });
    expect(access("LocalToken")).toEqual({
      tokens: [],
      calls: [{ line: line("return yield* serviceKey(LocalService);"), hoisted: false }],
      hoists: [],
      error: `${line("return yield* serviceKey(LocalService);")}: serviceKey token LocalService must be a module-level class or an import; use a factory provider`,
    });
    const shadowed = line("return yield* serviceKey(GatewayService);");
    expect(access("Nested")).toEqual({
      tokens: [],
      calls: [{ line: shadowed, hoisted: false }],
      hoists: [],
      error: `${shadowed}: serviceKey token GatewayService is shadowed where it is read; use a factory provider`,
    });

    // A class with no Effex usage gets no service access.
    for (const name of ["Plain", "Shadowed", "Outer", "LocalService"]) {
      expect(byName.get(name)?.services).toBeUndefined();
    }
    // Uncovered positions: a static method, a parameter-initialiser callback, a field
    // initialiser, a same-named local function, a class expression and a module-level helper.
    const covered = new Set(
      entries
        .flatMap((entry) => entry.services?.calls ?? [])
        .map(({ position }) => lineAt(position)),
    );
    const calls = new Set([
      ...lines("serviceKey("),
      ...lines("resolve(Repository"),
      ...lines("lookup(Tokens.Repository"),
    ]);
    calls.delete(line("function serviceKey(token"));
    expect([...calls].filter((number) => !covered.has(number))).toEqual([
      line("static create()") + 1,
      line("audit(read: () => unknown"),
      line("readonly lookup = () =>"),
      line("function serviceKey(token") + 3,
      line("const expression = class {") + 2,
      line("export function helper()") + 1,
    ]);
  });
});
