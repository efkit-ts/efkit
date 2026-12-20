import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { lazy } from "../src/extension.js";

describe("lazy", () => {
  it("marks a plain, a function and an Effect input as known", () => {
    const fn = () => 1;
    const effect = Effect.sync(() => 1);
    expect(lazy({ n: 1 }).known).toEqual({ value: { n: 1 } });
    expect(lazy(fn).known).toEqual({ value: fn });
    expect(lazy(effect).known).toEqual({ value: effect });
  });

  it("keeps a generator unknown until a factory resolves it", () => {
    const input = function* () {
      return 1;
    };
    const handle = lazy(input);
    expect(handle.known).toBeUndefined();
  });

  it("returns the same handle for an input that is already lazy", () => {
    const handle = lazy({ n: 1 });
    expect(lazy(handle)).toBe(handle);
    expect(lazy(lazy(handle))).toBe(handle);
  });

  it("yields itself once and returns the value sent back", () => {
    const handle = lazy(1);
    const iterator = handle[Symbol.iterator]();
    expect(iterator.next()).toEqual({ done: false, value: handle });
    expect(iterator.next(7)).toEqual({ done: true, value: 7 });
  });
});
