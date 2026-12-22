import { describe, expect, it } from "vitest";
import { createStore } from "../src/index.js";

describe("createStore", () => {
  it("gives its value and tells its readers when it changes", () => {
    const store = createStore(0);
    const seen: number[] = [];
    const stop = store.subscribe((value) => seen.push(value));

    expect(store.get()).toBe(0);
    store.set(1);
    store.set(1);
    expect(store.get()).toBe(1);
    expect(seen).toEqual([1]);

    stop();
    store.set(2);
    expect(seen).toEqual([1]);
  });
});
