import { parse } from "ripple/compiler";
import { describe, expect, it } from "vitest";
import { lazyProps } from "../../src/vite/lazy-props.js";

const transform = (source: string) => lazyProps(source, parse(source, "test.tsrx") as never);
const marker = 'Symbol.for("efkit.lazyProps")';

describe("the lazy props transform", () => {
  it("reads each destructured prop where it is used, and marks the component", () => {
    const out = transform(
      "export function Page({ data, params: p }) @{\n\t<p class={p.id}>{data.name}</p>\n}\n",
    )!;
    expect(out).toContain("function Page(__props)");
    expect(out).toContain("__props.params.id");
    expect(out).toContain("__props.data.name");
    expect(out).toContain(`Page[${marker}] = true;`);
  });

  it("keeps a shorthand object property's name", () => {
    const out = transform(
      "export function C({ data }) @{\n\tconst x = { data };\n\t<p>{x.data}</p>\n}\n",
    )!;
    expect(out).toContain("{ data: __props.data }");
  });

  it.each([
    ["a default", "export function C({ a = 1 }) @{\n\t<p>{a}</p>\n}\n"],
    ["a rest", "export function C({ a, ...rest }) @{\n\t<p>{a}</p>\n}\n"],
    ["a nested pattern", "export function C({ a: { b } }) @{\n\t<p>{b}</p>\n}\n"],
    [
      "a shadowed prop",
      "export function C({ a }) @{\n\tconst fn = (a) => a;\n\t<p>{fn(1)}</p>\n}\n",
    ],
    ["an assigned prop", "export function C({ a }) @{\n\ta = 2;\n\t<p>{a}</p>\n}\n"],
    ["a prop used as a component tag", "export function C({ Child }) @{\n\t<Child />\n}\n"],
    ["no props", "export function C() @{\n\t<p>x</p>\n}\n"],
  ])("leaves a component with %s as it is", (_name, source) => {
    expect(transform(source)).toBeUndefined();
  });
});
