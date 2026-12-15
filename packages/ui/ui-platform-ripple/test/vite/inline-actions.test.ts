import { parse } from "ripple/compiler";
import { describe, expect, it } from "vitest";
import type { SyntaxNode } from "../../src/vite/syntax-node.js";
import { actionHash } from "../../src/vite/action-hash.js";
import { inlineActions } from "../../src/vite/inline-actions.js";

const path = "/src/counter.tsrx";
const component = (body: string) => `import { track } from "ripple";
import { useEffectCallback } from "@efkit/ui-platform-ripple";
import { serviceKey } from "@efkit/core";
import { Label } from "./label";
import { CounterService } from "./counter.service";

const step = 2;

export function Counter({ data }) @{
	const count = track(data);
	const increment = useEffectCallback(${body});
	<Label>{count.value}</Label>
}
`;
const ok = `function* (delta) {
		"use server";
		const counter = yield* serviceKey(CounterService);
		return counter.bump(delta * step);
	}`;
const run = (source: string, client: boolean) =>
  inlineActions({
    source,
    program: parse(source, "x.tsrx") as unknown as SyntaxNode,
    path,
    client,
  });

describe("an inline server action", () => {
  it("stays in the server module, exported under the name the runtime registers", () => {
    const code = run(component(ok), false)!;
    expect(code).toContain("useEffectCallback(__efkitInline0)");
    expect(code).toMatch(/export const __efkitInline0 = function\* \(delta\) \{\s+const counter/);
    expect(code).not.toContain("use server");
    expect(code).toContain('import { serviceKey } from "@efkit/core";');
  });

  it("becomes a call by hash in the browser module, which drops what only the body imported", () => {
    const code = run(component(ok), true)!;
    expect(code).toContain(`__efkitRpc("${actionHash(path, "__efkitInline0")}"`);
    expect(code).not.toContain("serviceKey");
    expect(code).not.toContain("CounterService");
    expect(code).not.toContain("counter.bump");
    // The template reads Label and the component reads track: both stay.
    expect(code).toContain('import { Label } from "./label";');
    expect(code).toContain('import { track } from "ripple";');
  });

  it("numbers every function of a file in source order", () => {
    const two = component(ok).replace(
      "const increment",
      `const other = useEffectCallback(function* () { "use server"; return step; });\n\tconst increment`,
    );
    const code = run(two, false)!;
    expect(code).toContain("export const __efkitInline0 = function* () {");
    expect(code).toContain("export const __efkitInline1 = function* (delta)");
  });

  it("refuses to read a variable of the component, which it cannot reach", () => {
    const captured = ok.replace("delta * step", "count.value + step");
    expect(() => run(component(captured), false)).toThrow(
      "cannot read count from the component: take it as an argument",
    );
    expect(() => run(component(ok.replace("delta * step", "data.id")), true)).toThrow(/read data/);
  });

  it("lets the body shadow a component name with its own", () => {
    const shadowed = ok
      .replace("const counter", "const count")
      .replace("counter.bump", "count.bump");
    expect(run(component(shadowed), false)).toContain("__efkitInline0");
  });

  it("leaves a file without the directive alone", () => {
    expect(run(component("function* () { return 1; }"), true)).toBeUndefined();
  });

  it("is a function expression, not a declaration", () => {
    const declaration = `export function Page() @{
	function load() {
		"use server";
		return 1;
	}
	<p>{load()}</p>
}`;
    expect(() => run(declaration, true)).toThrow("must be a function expression");
  });
});
