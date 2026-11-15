import { describe, expect, it } from "vitest";
import { GetMetadata, SetMetadata, applyDecorators } from "../src/index.js";
import { metadata } from "../src/extension.js";
import type { MetadataKey } from "../src/index.js";

describe("metadata decorator utilities", () => {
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
      guard() {
        return "guard result";
      }
      filter() {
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
      execute() {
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
      execute() {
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
