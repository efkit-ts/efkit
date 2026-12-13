import { describe, expect, it } from "vitest";
import type { MetadataKey, MetadataRegistry } from "../src/index.js";
import { metadata, methodDependency } from "../src/extension.js";
import { GetMetadata, SetMetadata, applyDecorators, createToken } from "../src/index.js";
import { coreMetadata } from "../src/metadata/metadata-keys.js";

describe("metadata decorator utilities", () => {
  it("keeps declarations on their own targets and snapshots late additions per application", () => {
    const Value: MetadataKey<string | undefined> = Symbol("class-value");
    const Many: MetadataKey<readonly string[]> = Symbol("class-many");
    class Base {}
    class Derived extends Base {}
    SetMetadata(Value, undefined)(Base);
    metadata.add(Many, Base, "first");
    const declarations: MetadataRegistry = metadata;
    const original = declarations.fork();
    const snapshot = original.snapshot();
    metadata.add(Many, Base, "later");
    SetMetadata(Value, "derived")(Derived);
    original.add(Many, Base, "local");
    expect(snapshot.has(Value, Base)).toBe(true);
    expect(snapshot.get(Value, Base)).toBeUndefined();
    expect(snapshot.has(Value, Derived)).toBe(false);
    expect(original.get(Many, Base)).toEqual(["first", "local"]);
    expect(snapshot.get(Many, Base)).toEqual(["first"]);
    expect(metadata.get(Many, Base)).toEqual(["first", "later"]);
    expect(metadata.get(Value, Derived)).toBe("derived");
    expect(original.has(Value, Derived)).toBe(false);
    expect(Object.getOwnPropertySymbols(Base).length).toBeGreaterThan(0);
    expect(Object.getOwnPropertySymbols(Derived).length).toBeGreaterThan(0);
  });

  it("retains symbol-target declarations and immutable class facts without inheriting them", () => {
    const Value: MetadataKey<string> = Symbol("symbol-value");
    const target = Symbol("target");
    const before = metadata.snapshot();
    metadata.set(Value, target, "symbol");
    expect(before.has(Value, target)).toBe(false);
    expect(metadata.fork().get(Value, target)).toBe("symbol");
    const Facts: MetadataKey<{ readonly value: string }> = Symbol("immutable-facts");
    class Base {}
    class Derived extends Base {}
    const facts = Object.freeze({ value: "definition" });
    Object.defineProperty(Base, Facts, { value: facts });
    expect(metadata.fork().get(Facts, Base)).toBe(facts);
    expect(metadata.has(Facts, Derived)).toBe(false);
  });

  it("copies method bindings to replacements without changing earlier snapshots", () => {
    const innerToken = createToken<string>("inner");
    const outerToken = createToken<string>("outer");
    function inner() {}
    function outer() {}
    const readInner = methodDependency(inner, innerToken);
    const before = metadata.snapshot();
    const readOuter = methodDependency(outer, outerToken, undefined, inner);
    const bindings = metadata.get(coreMetadata.methodDependencies, outer);
    expect(before.get(coreMetadata.methodDependencies, outer)).toBeUndefined();
    expect(bindings?.map(({ token }) => token)).toEqual([innerToken, outerToken]);
    expect(metadata.get(coreMetadata.methodDependencies, inner)).toHaveLength(1);
    const instance = {};
    bindings![0]!.bind(instance, "inside");
    bindings![1]!.bind(instance, "outside");
    expect(readInner(instance)).toBe("inside");
    expect(readOuter(instance)).toBe("outside");
  });

  it("supports shorthand class decorators and typed callback reads", () => {
    const Flag: MetadataKey<boolean> = Symbol("flag");
    const NewDecorator = (value: boolean) => SetMetadata(Flag, value);
    @NewDecorator(true)
    class Example {}
    let read: boolean | undefined;
    GetMetadata(Flag, (value) => {
      read = value;
    })(Example);
    expect(read).toBe(true);
    expect(metadata.get(Flag, Example)).toBe(true);
    GetMetadata(Flag, (value) => {
      read = value;
    })(class Unannotated {});
    expect(read).toBeUndefined();
  });

  it("uses the same method metadata for modern decorators and manual property calls", () => {
    const Role: MetadataKey<string> = Symbol("role");
    const observed: (string | undefined)[] = [];
    class Service {
      @SetMetadata(Role, "guard")
      guard(this: void) {
        return "guard result";
      }
      filter(this: void) {
        return "filter result";
      }
    }
    class Derived extends Service {}
    SetMetadata(Role, "filter")(Service.prototype, "filter");
    GetMetadata(Role, (value) => {
      observed.push(value);
    })(Service.prototype, "guard");
    GetMetadata(Role, (value) => {
      observed.push(value);
    })(Derived.prototype, "guard");
    GetMetadata(Role, (value) => {
      observed.push(value);
    })(Service.prototype, "filter");
    expect(observed).toEqual(["guard", "guard", "filter"]);
    expect(metadata.get(Role, Service.prototype.guard)).toBe("guard");
    expect(metadata.get(Role, Service.prototype.filter)).toBe("filter");
    expect(metadata.get(Role, Service)).toBeUndefined();
    expect(new Service().guard()).toBe("guard result");
  });

  it("composes setters, getters and custom decorators in the given order", () => {
    const Role: MetadataKey<string> = Symbol("role");
    const order: string[] = [];
    const NewDecorator = (value: string) =>
      applyDecorators(
        SetMetadata(Role, value),
        GetMetadata(Role, (current) => {
          order.push(String(current));
        }),
        () => {
          order.push("custom");
        },
      );
    @NewDecorator("class")
    class Example {
      @NewDecorator("method")
      execute(this: void) {
        return "value";
      }
    }
    expect(order).toEqual(["method", "custom", "class", "custom"]);
    expect(metadata.get(Role, Example)).toBe("class");
    expect(metadata.get(Role, Example.prototype.execute)).toBe("method");
    expect(new Example().execute()).toBe("value");
  });

  it("forwards method replacements to subsequent decorators and the compiler", () => {
    const Role: MetadataKey<string> = Symbol("role");
    class Example {
      @applyDecorators(
        (original: () => string) => () => `${original()}!`,
        SetMetadata(Role, "wrapped"),
      )
      execute(this: void) {
        return "value";
      }
    }
    expect(new Example().execute()).toBe("value!");
    expect(metadata.get(Role, Example.prototype.execute)).toBe("wrapped");
  });

  it("forwards class replacements to subsequent metadata decorators", () => {
    const Role: MetadataKey<string> = Symbol("role");
    @applyDecorators(
      () =>
        class {
          readonly replaced = true;
        },
      SetMetadata(Role, "replacement"),
    )
    class Example {}
    expect(new Example()).toHaveProperty("replaced", true);
    expect(metadata.get(Role, Example)).toBe("replacement");
  });

  it("rejects invalid properties without invoking getters", () => {
    const Role: MetadataKey<string> = Symbol("role");
    class Example {
      get value() {
        throw new Error("Getter must not run");
      }
    }
    const set = SetMetadata(Role, "invalid");
    expect(() => set(Example.prototype, "value")).toThrow("must refer to a method");
    expect(() => set(Example.prototype, "missing")).toThrow("must refer to a method");
    expect(() => set(Example, { kind: "field" })).toThrow("support classes and methods");
  });

  it("propagates decorator failures and rejects invalid replacements", () => {
    const failure = new Error("decoration failed");
    let reached = false;
    const decorator = applyDecorators(
      () => {
        throw failure;
      },
      () => {
        reached = true;
      },
    );
    expect(() => decorator(class Example {})).toThrow(failure);
    expect(reached).toBe(false);
    expect(() => applyDecorators(() => 42)(class Example {})).toThrow("with a function");
  });
});
