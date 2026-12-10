import { describe, expect, it } from "vitest";
import type { ConfiguredModule } from "../src/contracts.js";
import { createModuleGraph } from "../src/composition/module-graph.js";
import { metadata } from "../src/extension.js";
import { Module, UseModule } from "../src/index.js";

function graphOf(root: Parameters<typeof createModuleGraph>[0]) {
  return () => createModuleGraph(root, metadata.snapshot());
}

describe("unique modules", () => {
  it("validates the option like rootOnly", () => {
    for (const unique of ["yes", 1, null]) {
      expect(() => Module({ unique } as never)(class {})).toThrow(
        "Module unique must be a boolean",
      );
    }
    expect(() => Module({ unique: true })(class {})).not.toThrow();
    expect(() => Module({ unique: false })(class {})).not.toThrow();
  });

  it("rejects a second non-shared use under one importer, naming module and importer", () => {
    @Module({ unique: true })
    class Single {}
    @Module()
    @UseModule(Single)
    @UseModule(Single)
    class Root {}
    expect(graphOf(Root)).toThrow(
      "Single is unique: Root uses it more than once; declare it once or share it",
    );
  });

  it("counts configured uses by module class, whatever their options", () => {
    @Module({ unique: true })
    class Single {
      static configure(options: { readonly value: number }): ConfiguredModule<typeof Single> {
        return { module: Single, options };
      }
    }
    @Module()
    @UseModule(Single.configure({ value: 1 }))
    @UseModule(Single.configure({ value: 2 }))
    class Root {}
    expect(graphOf(Root)).toThrow("Single is unique: Root uses it more than once");
  });

  it("leaves modules without the option open to repeated uses", () => {
    @Module()
    class Open {}
    @Module({ unique: false })
    class Explicit {}
    @Module()
    @UseModule(Open)
    @UseModule(Open)
    @UseModule(Explicit)
    @UseModule(Explicit)
    class Root {}
    expect(graphOf(Root)).not.toThrow();
  });

  it("exempts shared uses and counts one non-shared use beside them", () => {
    @Module({ unique: true })
    class Single {}
    @Module()
    @UseModule(Single, { shared: true })
    @UseModule(Single, { shared: true })
    class Shared {}
    @Module()
    @UseModule(Single)
    @UseModule(Single, { shared: true })
    @UseModule(Single, { shared: true })
    class Mixed {}
    @Module()
    @UseModule(Single)
    @UseModule(Single)
    @UseModule(Single, { shared: true })
    class Doubled {}
    expect(graphOf(Shared)).not.toThrow();
    expect(graphOf(Mixed)).not.toThrow();
    expect(graphOf(Doubled)).toThrow("Single is unique: Doubled uses it more than once");
  });

  it("treats uses under different importers as nested, not siblings", () => {
    @Module({ unique: true })
    class Single {}
    @Module()
    @UseModule(Single)
    class Left {}
    @Module()
    @UseModule(Single)
    class Right {}
    @Module()
    @UseModule(Left)
    @UseModule(Right)
    @UseModule(Single)
    class Root {}
    expect(graphOf(Root)).not.toThrow();
  });

  it("reports a sibling use below the root as that importer's", () => {
    @Module({ unique: true })
    class Single {}
    @Module()
    @UseModule(Single)
    @UseModule(Single)
    class Feature {}
    @Module()
    @UseModule(Feature)
    class Root {}
    expect(graphOf(Root)).toThrow("Single is unique: Feature uses it more than once");
  });

  it("combines with rootOnly: the root importer rule and the sibling rule both apply", () => {
    @Module({ rootOnly: true, unique: true })
    class Restricted {}
    @Module()
    @UseModule(Restricted)
    class Feature {}
    @Module()
    @UseModule(Feature)
    class Indirect {}
    @Module()
    @UseModule(Restricted)
    @UseModule(Restricted)
    class Twice {}
    @Module()
    @UseModule(Restricted)
    class Once {}
    expect(graphOf(Indirect)).toThrow("Restricted is root-only");
    expect(graphOf(Twice)).toThrow("Restricted is unique: Twice uses it more than once");
    expect(graphOf(Once)).not.toThrow();
  });
});
