import { it } from "@effect/vitest";
import { Duration, Effect } from "effect";
import { Persistence } from "effect/persistence";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { memoryBacking } from "../src/adapters/memory-backing.js";
import { memory } from "../src/adapters/memory.js";

it.effect("bounds the shared backing across namespaces and clears only one store", () =>
  Effect.gen(function* () {
    const backing = yield* memoryBacking(2);
    const first = yield* backing.make("first");
    const second = yield* backing.make("second");
    yield* first.set("a", { value: 1 }, undefined);
    yield* second.set("a", { value: 2 }, undefined);
    expect(yield* first.get("a")).toEqual({ value: 1 });
    yield* second.set("b", { value: 3 }, undefined);
    expect(yield* second.get("a")).toBeUndefined();
    expect(yield* first.get("a")).toEqual({ value: 1 });
    yield* first.clear;
    expect(yield* first.get("a")).toBeUndefined();
    expect(yield* second.get("b")).toEqual({ value: 3 });
  }),
);

it.effect("copies encoded values, supports bulk operations and expires per-entry TTL", () =>
  Effect.gen(function* () {
    const backing = yield* memoryBacking(4);
    const store = yield* backing.make("bulk");
    const value = { nested: { name: "original" } };
    yield* store.setMany([
      ["a", value, Duration.millis(100)],
      ["b", { value: 2 }, undefined],
    ]);
    value.nested.name = "changed";
    const first = yield* store.get("a");
    expect(first).toEqual({ nested: { name: "original" } });
    if (!first || !("nested" in first)) {
      throw new Error("Missing stored value");
    }
    (first.nested as { name: string }).name = "mutated";
    expect(yield* store.get("a")).toEqual({ nested: { name: "original" } });
    yield* TestClock.adjust("99 millis");
    expect(yield* store.getMany(["a", "b"])).toEqual([
      { nested: { name: "original" } },
      { value: 2 },
    ]);
    yield* TestClock.adjust("1 millis");
    expect(yield* store.getMany(["a", "b"])).toEqual([undefined, { value: 2 }]);
  }),
);

it.effect("separates store IDs and keys containing ambiguous delimiters", () =>
  Effect.gen(function* () {
    const backing = yield* memoryBacking(2);
    const first = yield* backing.make("a:b");
    const second = yield* backing.make("a");
    yield* first.set("c", { value: 1 }, undefined);
    yield* second.set("b:c", { value: 2 }, undefined);
    expect(yield* first.get("c")).toEqual({ value: 1 });
    expect(yield* second.get("b:c")).toEqual({ value: 2 });
  }),
);

it.effect("surfaces non-serializable backing values without storing them", () =>
  Effect.gen(function* () {
    const backing = yield* memoryBacking(1);
    const store = yield* backing.make("errors");
    const cyclic: { self?: object } = {};
    cyclic.self = cyclic;
    const error = yield* Effect.flip(store.set("bad", cyclic, undefined));
    expect(error).toBeInstanceOf(Persistence.PersistenceError);
    expect(error.cause).toBeInstanceOf(TypeError);
    expect(yield* store.get("bad")).toBeUndefined();
  }),
);

it("rejects invalid backing capacity at declaration", () => {
  expect(() => memory({ capacity: 0 })).toThrow("positive safe integer");
  expect(() => memory({ capacity: 1.5 })).toThrow("positive safe integer");
});
