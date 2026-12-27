import type { SyntaxNode } from "@efkit/vite/syntax";
import { actionHash, inlineActions } from "@efkit/vite";
import { parseAst } from "vite";
import { describe, expect, it } from "vitest";
import { reactInlineActionsRenderer } from "../../src/vite/inline-actions-renderer.js";

const path = "/src/counter.tsx";
const component = (call: string, imported = "useDispatcher") => `import { useState } from "react";
import { ${imported} } from "@efkit/ui-platform-react/hydration";
import { serviceKey } from "@efkit/core";
import { Label } from "./label";
import { Bump } from "./bump.actions";
import { CounterService } from "./counter.service";

const step = 2;

export function Counter({ data }) {
  const [count, setCount] = useState(data);
  const bump = ${call};
  return (
    <button className="count" onClick={async () => setCount(await bump(new Bump({ delta: 1 })))}>
      <Label>{count}</Label>
    </button>
  );
}
`;
const own = `useServerAction(function* (delta) {
    const counter = yield* serviceKey(CounterService);
    return counter.bump(delta * step);
  })`;
const both = `import { useDispatcher, useServerAction } from "@efkit/ui-platform-react/hydration";`;

const run = (source: string, client: boolean, file = path) =>
  inlineActions({
    source,
    program: parseAst(source, { lang: "tsx" }) as unknown as SyntaxNode,
    path: file,
    client,
    renderer: reactInlineActionsRenderer,
  });

describe("useDispatcher compiled over a .tsx program", () => {
  it("passes the server module's function, which dispatches the action, as the second argument", () => {
    const code = run(component("useDispatcher(Bump)"), false)!;
    expect(code).toContain("useDispatcher(Bump, __efkitInline0)");
    expect(code).toMatch(/export const __efkitInline0 = function\* \(action\) \{/);
    expect(code).toContain("yield* __efkitServiceKey(__efkitDispatcher)");
    expect(code).toContain("dispatcher.dispatchEffect(action._tag, action)");
    expect(code).toContain('import { Dispatcher as __efkitDispatcher } from "@efkit/events";');
    expect(code).not.toContain("__efkitRpc");
    // The JSX is left for Vite to compile, as written.
    expect(code).toContain('<button className="count"');
  });

  it("passes a request by id in the browser module, which never imports the dispatcher", () => {
    const code = run(component("useDispatcher(Bump)"), true)!;
    expect(code).toContain(
      `useDispatcher(Bump, (action, signal) => __efkitRpc("${actionHash(path, "__efkitInline0")}", [action], { signal }))`,
    );
    expect(code).toContain(
      'import { rpc as __efkitRpc } from "@efkit/ui-platform-react/hydration";',
    );
    expect(code).not.toMatch(/__efkitDispatcher|dispatchEffect|__efkitServiceKey|@efkit\/events/);
    expect(code).toContain('import { useState } from "react";');
    expect(code).toContain('import { Label } from "./label";');
  });

  it("numbers every call of a file in source order, and follows an alias", () => {
    const two = component("useDispatcher(Bump)", "useDispatcher as dispatcher").replace(
      "const bump = useDispatcher(Bump);",
      "const first = dispatcher(Bump);\n  const second = dispatcher(Bump);",
    );
    const code = run(two, false)!;
    expect(code).toContain("const first = dispatcher(Bump, __efkitInline0);");
    expect(code).toContain("const second = dispatcher(Bump, __efkitInline1);");
    expect(code).toContain("export const __efkitInline1 = function*");
  });

  it("follows the import from the root entry too, and takes a trailing comma", () => {
    const source = component("useDispatcher(Bump,)").replace(
      '"@efkit/ui-platform-react/hydration"',
      '"@efkit/ui-platform-react"',
    );
    expect(run(source, false)).toContain("useDispatcher(Bump, __efkitInline0)");
  });

  it("takes exactly one argument", () => {
    expect(() => run(component("useDispatcher()"), false)).toThrow(
      "exactly one argument, the action's class, and not 0",
    );
    expect(() => run(component("useDispatcher(Bump, other)"), true)).toThrow(/not 2/);
  });

  it("leaves a file that does not import the hooks from the runtime alone", () => {
    expect(
      run(component("useDispatcher(Bump)", "useState as useDispatcher"), false),
    ).toBeUndefined();
    const elsewhere = component("useDispatcher(Bump)").replace(
      '"@efkit/ui-platform-react/hydration"',
      '"./elsewhere"',
    );
    expect(run(elsewhere, true)).toBeUndefined();
    expect(run(component("useState(1)"), true)).toBeUndefined();
  });
});

describe("useServerAction compiled over a .tsx program", () => {
  const source = component(own, "useServerAction");

  it("stays in the server module, exported under the name the runtime registers", () => {
    const code = run(source, false)!;
    expect(code).toContain("useServerAction(__efkitInline0)");
    expect(code).toMatch(/export const __efkitInline0 = function\* \(delta\) \{\s+const counter/);
    expect(code).toContain('import { serviceKey } from "@efkit/core";');
    expect(code).not.toContain("__efkitDispatcher");
  });

  it("takes an arrow function without a directive", () => {
    const code = run(
      component("useServerAction(async (delta) => delta * 2)", "useServerAction"),
      false,
    )!;
    expect(code).toContain("useServerAction(__efkitInline0)");
    expect(code).toContain("export const __efkitInline0 = async (delta) => delta * 2;");
  });

  it("becomes a request by id in the browser, which drops what only the function imported", () => {
    const code = run(source, true)!;
    expect(code).toContain(
      `useServerAction((...args) => __efkitRpc("${actionHash(path, "__efkitInline0")}", args))`,
    );
    expect(code).not.toContain("serviceKey");
    expect(code).not.toContain("CounterService");
    expect(code).not.toContain("counter.bump");
    // The JSX reads Label and the component reads useState: both stay.
    expect(code).toContain('import { Label } from "./label";');
    expect(code).toContain('import { useState } from "react";');
  });

  it("is numbered with the calls of useDispatcher, in source order", () => {
    const mixed = component(own, "useServerAction")
      .replace(/import \{ useServerAction \}.*\n/, `${both}\n`)
      .replace("const bump =", "const first = useDispatcher(Bump);\n  const bump =");
    const code = run(mixed, false)!;
    expect(code).toContain("useDispatcher(Bump, __efkitInline0)");
    expect(code).toContain("useServerAction(__efkitInline1)");
    expect(code).toContain("export const __efkitInline1 = function* (delta)");
  });

  it("refuses to read a variable of the component, which it cannot reach", () => {
    const captured = own.replace("delta * step", "count + step");
    expect(() => run(component(captured, "useServerAction"), false)).toThrow(
      "cannot read count from the component: take it as an argument",
    );
    expect(() =>
      run(component(own.replace("delta * step", "data.id"), "useServerAction"), true),
    ).toThrow(/read data/);
  });

  it("lets the function shadow a component name with its own", () => {
    const shadowed = own
      .replace("const counter", "const count")
      .replace("counter.bump", "count.bump");
    expect(run(component(shadowed, "useServerAction"), false)).toContain("__efkitInline0");
  });

  it.each([
    ["an action class", "useServerAction(Bump)"],
    ["a value", "useServerAction(1)"],
    ["no argument", "useServerAction()"],
  ])("refuses %s", (_name, call) => {
    expect(() => run(component(call, "useServerAction"), true)).toThrow(
      "one function expression, a generator or an async function",
    );
  });

  it("compiles a `.ts` file the same way, where a hook lives outside JSX", () => {
    const source = `import { useDispatcher } from "@efkit/ui-platform-react/hydration";
import { Bump } from "./bump.actions";
export const useCounter = () => useDispatcher(Bump);
`;
    expect(run(source, true, "/src/hooks/use-counter.ts")).toContain(
      `useDispatcher(Bump, (action, signal) => __efkitRpc("${actionHash("/src/hooks/use-counter.ts", "__efkitInline0")}", [action], { signal }))`,
    );
  });
});
