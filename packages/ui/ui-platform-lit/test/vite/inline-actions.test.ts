import type { SyntaxNode } from "@efkit/vite/syntax";
import { actionHash, inlineActions } from "@efkit/vite";
import { parseAst } from "vite";
import { describe, expect, it } from "vitest";
import { litInlineActionsRenderer } from "../../src/vite/inline-actions-renderer.js";

const path = "/src/counter.ts";
const source = `import { useDispatcher, useServerAction } from "@efkit/ui-platform-lit";
import { Bump } from "./bump.actions";

export class Counter extends LitElement {
  @useDispatcher(Bump)
  private bump!: (action: Bump) => Promise<number>;

  private run = useServerAction(this, function* (delta: number) {
    return delta * 2;
  });
}
`;

const run = (client: boolean) =>
  inlineActions({
    source,
    program: parseAst(source, { lang: "ts" }) as unknown as SyntaxNode,
    path,
    client,
    renderer: litInlineActionsRenderer,
  })!;

describe("Lit server actions", () => {
  it("passes a lazy server dispatcher wrapper to the decorator and names the server function", () => {
    const code = run(false);
    expect(code).toContain("@useDispatcher(Bump, (...args) => __efkitInline0(...args))");
    expect(code).toContain("useServerAction(this, __efkitInline1)");
    expect(code).toContain("export const __efkitInline0 = function*");
    expect(code).toContain("export const __efkitInline1 = function*");
  });

  it("passes browser stubs in the client build", () => {
    const code = run(true);
    expect(code).toContain(
      `@useDispatcher(Bump, (action, signal) => __efkitRpc("${actionHash(path, "__efkitInline0")}", [action], { signal }))`,
    );
    expect(code).toContain(
      `useServerAction(this, (...args) => __efkitRpc("${actionHash(path, "__efkitInline1")}", args))`,
    );
  });
});
