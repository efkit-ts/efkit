import { compileFunction } from "node:vm";
import { parseAst } from "vite";
import { describe, expect, it, vi } from "vitest";
import type { SyntaxNode } from "../src/syntax/index.js";
import { serverHotModule } from "../src/services/server-hot-module.js";

const transform = (source: string) =>
  serverHotModule(source, parseAst(source, { lang: "ts" }) as unknown as SyntaxNode);

/** A module's successive versions, evaluated the way Vite's runner keeps `import.meta.hot.data`. */
function hotModule() {
  const data: Record<string, unknown> = {};
  const invalidate = vi.fn();
  let accepted: (() => void) | undefined;
  const hot = { data, invalidate, accept: (callback: () => void) => (accepted = callback) };
  return {
    invalidate,
    load(source: string): Record<string, unknown> {
      const code = `${transform(source)!
        .replaceAll("import.meta.hot", "hot")
        .replace(
          /export \{ (.*) \};/,
          (_, specifiers: string) =>
            `const exports = { ${specifiers.replace(/(\w+) as (\w+)/g, "$2: $1")} };`,
        )}\nreturn exports;`;
      const exports = compileFunction(code, ["hot"])(hot) as Record<string, unknown>;
      accepted?.();
      return exports;
    },
  };
}

describe("a server component module's hot update", () => {
  it("keeps the exports the application took, calling the latest version", () => {
    const module = hotModule();
    const first = module.load(`export function Card() { return "one"; }
export default () => "page one";`);
    module.load(`export function Card() { return "two"; }
export default () => "page two";`);

    expect((first.Card as () => string)()).toBe("two");
    expect((first.default as () => string)()).toBe("page two");
    expect(module.invalidate).not.toHaveBeenCalled();
  });

  it("goes on to the importers when the exports cannot be replaced in place", () => {
    const renamed = hotModule();
    renamed.load(`export function Card() {}`);
    renamed.load(`export function Tile() {}`);
    expect(renamed.invalidate).toHaveBeenCalledOnce();

    const value = hotModule();
    value.load(`export const title = "one";`);
    expect(value.invalidate).toHaveBeenCalledOnce();

    const kind = hotModule();
    kind.load(`export class Store {}`);
    expect(kind.invalidate).toHaveBeenCalledOnce();
  });

  it("leaves a module the application reads when it starts to its importers", () => {
    expect(transform(`export { Card } from "./card";`)).toBeUndefined();
    expect(transform(`export * from "./card";`)).toBeUndefined();
    expect(transform(`@Page(Card) export class HomePage {}`)).toBeUndefined();
    expect(transform(`const a = 1;`)).toBeUndefined();
  });
});
