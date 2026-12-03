import { Context } from "effect";
import { describe, expect, it } from "vitest";
import { createModuleGraph } from "../src/composition/module-graph.js";
import { metadata } from "../src/extension.js";
import { Module, UseLayer, UseModule, createToken } from "../src/index.js";
import * as core from "../src/index.js";

describe("UseLayer", () => {
  it("collects interleaved providers under their owner without synthetic imports in the staged graph", () => {
    const First = createToken<string>("first-declaration");
    const Second = createToken<string>("second-declaration");
    @Module()
    class Child {}
    @Module()
    @UseLayer(First, "first")
    @UseModule(Child)
    @UseLayer(Second, "second")
    class Root {}
    const { graph, earlyProviders } = createModuleGraph(Root, metadata.snapshot());
    expect(graph.uses.map(({ module }) => module)).toEqual([Child]);
    expect(earlyProviders.map(({ provider }) => provider.token)).toEqual([First, Second]);
    expect(earlyProviders.map(({ owners }) => [...(owners ?? [])])).toEqual([[Root], [Root]]);
  });

  it("exposes only UseLayer and rejects invalid provider inputs", () => {
    expect(core).not.toHaveProperty("UseProvider");
    expect(() => {
      // @ts-expect-error A value binding requires a valid token.
      UseLayer("invalid", "value");
    }).toThrow("UseLayer requires a class, symbol or Effect service key");
    expect(() => {
      // @ts-expect-error Provider declarations must be descriptors.
      UseLayer(null);
    }).toThrow("UseLayer requires a provider descriptor");
    const key = Context.Service<never, string>("test/use-layer/key");
    expect(() => {
      // @ts-expect-error Effect service keys require a binding.
      UseLayer(key);
    }).toThrow("Effect service keys require an explicit provider binding");
  });
});
