import type { SyntaxNode } from "@efkit/vite/syntax";
import { actionHash, inlineActions } from "@efkit/vite";
import { parse } from "ripple/compiler";
import { describe, expect, it } from "vitest";
import { inlineActionsRenderer } from "../../src/vite/inline-actions-renderer.js";

const path = "/src/counter.tsrx";
const component = (call: string, imported = "useDispatcher") => `import { track } from "ripple";
import { ${imported} } from "@efkit/ui-platform-ripple";
import { serviceKey } from "@efkit/core";
import { Label } from "./label";
import { Bump } from "./bump.action";
import { CounterService } from "./counter.service";

const step = 2;

export function Counter({ data }) @{
	const count = track(data);
	const bump = ${call};
	<Label>{count.value}</Label>
}
`;
const own = `useServerAction(function* (delta) {
		"use server";
		const counter = yield* serviceKey(CounterService);
		return counter.bump(delta * step);
	})`;
const both = `import { useDispatcher, useServerAction } from "@efkit/ui-platform-ripple";`;
const run = (source: string, client: boolean) =>
  inlineActions({
    source,
    program: parse(source, "x.tsrx") as unknown as SyntaxNode,
    path,
    client,
    renderer: inlineActionsRenderer,
  });

describe("useDispatcher compiled", () => {
  it("passes the server module's function, which dispatches the action, as the second argument", () => {
    const code = run(component("useDispatcher(Bump)"), false)!;
    expect(code).toContain("useDispatcher(Bump, __efkitInline0)");
    expect(code).toMatch(/export const __efkitInline0 = function\* \(action\) \{/);
    expect(code).toContain("yield* __efkitServiceKey(__efkitDispatcher)");
    expect(code).toContain("dispatcher.dispatchEffect(action._tag, action)");
    expect(code).toContain('import { Dispatcher as __efkitDispatcher } from "@efkit/events";');
    expect(code).toContain('import { serviceKey as __efkitServiceKey } from "@efkit/core";');
    expect(code).not.toContain("__efkitRpc");
  });

  it("passes a request by hash in the browser module, which never imports the dispatcher", () => {
    const code = run(component("useDispatcher(Bump)"), true)!;
    expect(code).toContain(
      `useDispatcher(Bump, (action, signal) => __efkitRpc("${actionHash(path, "__efkitInline0")}", [action], { s: signal, r: new Set() }))`,
    );
    expect(code).toContain('import { rpc as __efkitRpc } from "ripple/internal/client";');
    expect(code).not.toMatch(/__efkitDispatcher|dispatchEffect|__efkitServiceKey|@efkit\/events/);
    expect(code).toContain('import { Label } from "./label";');
  });

  it("numbers every call of a file in source order, and follows an alias", () => {
    const two = component("useDispatcher(Bump)", "useDispatcher as dispatcher").replace(
      "const bump = useDispatcher(Bump);",
      "const first = dispatcher(Bump);\n\tconst second = dispatcher(Bump);",
    );
    const code = run(two, false)!;
    expect(code).toContain("const first = dispatcher(Bump, __efkitInline0);");
    expect(code).toContain("const second = dispatcher(Bump, __efkitInline1);");
    expect(code).toContain("export const __efkitInline1 = function*");
  });

  it("follows the import from the client entry, and takes a trailing comma", () => {
    const source = component("useDispatcher(Bump,)").replace(
      '"@efkit/ui-platform-ripple"',
      '"@efkit/ui-platform-ripple/hydration"',
    );
    expect(run(source, false)).toContain("useDispatcher(Bump, __efkitInline0)");
  });

  it("takes exactly one argument", () => {
    expect(() => run(component("useDispatcher()"), false)).toThrow(
      "exactly one argument, the action's class, and not 0",
    );
    expect(() => run(component("useDispatcher(Bump, other)"), true)).toThrow(/not 2/);
  });

  it("leaves a file that does not import the hooks from the platform alone", () => {
    expect(run(component("useDispatcher(Bump)", "track as useDispatcher"), false)).toBeUndefined();
    const elsewhere = component("useDispatcher(Bump)").replace(
      '"@efkit/ui-platform-ripple"',
      '"./elsewhere"',
    );
    expect(run(elsewhere, true)).toBeUndefined();
    expect(run(component("track(1)"), true)).toBeUndefined();
  });
});

describe("the lines of a component", () => {
  // Ripple hashes a `<style>` by its place in the file: the browser and the server must find it there.
  const lineOf = (code: string) => code.slice(0, code.indexOf("<style>")).split("\n").length;
  const styled = (call: string, imported: string) =>
    `${component(call, imported)}\t<style>.counter { color: red; }</style>\n`;

  it.each([
    ["useDispatcher", "useDispatcher(Bump)"],
    ["useServerAction", own],
  ])("keeps what follows %s on its line, in the browser module as on the server", (_name, call) => {
    const source = styled(call, _name);
    expect(lineOf(run(source, true)!)).toBe(lineOf(source));
    expect(lineOf(run(source, false)!)).toBe(lineOf(source));
  });
});

describe("useServerAction compiled", () => {
  const source = component(own, "useServerAction");

  it("stays in the server module, exported under the name the runtime registers", () => {
    const code = run(source, false)!;
    expect(code).toContain("useServerAction(__efkitInline0)");
    expect(code).toMatch(/export const __efkitInline0 = function\* \(delta\) \{\s+const counter/);
    expect(code).not.toContain("use server");
    expect(code).toContain('import { serviceKey } from "@efkit/core";');
    expect(code).not.toContain("__efkitDispatcher");
  });

  it("becomes a request by hash in the browser, which drops what only the function imported", () => {
    const code = run(source, true)!;
    expect(code).toContain(
      `useServerAction((...args) => __efkitRpc("${actionHash(path, "__efkitInline0")}", args, { r: new Set() }))`,
    );
    expect(code).not.toContain("serviceKey");
    expect(code).not.toContain("CounterService");
    expect(code).not.toContain("counter.bump");
    // The template reads Label and the component reads track: both stay.
    expect(code).toContain('import { Label } from "./label";');
    expect(code).toContain('import { track } from "ripple";');
  });

  it("is numbered with the calls of useDispatcher, in source order", () => {
    const mixed = component(own, "useServerAction")
      .replace(/import \{ useServerAction \}.*\n/, `${both}\n`)
      .replace("const bump =", "const first = useDispatcher(Bump);\n\tconst bump =");
    const code = run(mixed, false)!;
    expect(code).toContain("useDispatcher(Bump, __efkitInline0)");
    expect(code).toContain("useServerAction(__efkitInline1)");
    expect(code).toContain("export const __efkitInline1 = function* (delta)");
  });

  it("refuses to read a variable of the component, which it cannot reach", () => {
    const captured = own.replace("delta * step", "count.value + step");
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
    ["a plain callback", "useServerAction(() => 1)"],
    ["a function without the directive", "useServerAction(function* () { return 1; })"],
    ["an action class", "useServerAction(Bump)"],
    ["no argument", "useServerAction()"],
  ])("refuses %s", (_name, call) => {
    expect(() => run(component(call, "useServerAction"), true)).toThrow(
      'one function expression whose body starts with "use server"',
    );
  });
});
