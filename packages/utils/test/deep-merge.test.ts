import { describe, expect, it } from "vitest";
import { deepMerge } from "../src/index.js";

describe("deepMerge", () => {
  it("merges nested plain objects key by key without changing either input", () => {
    const target = Object.freeze({ app: Object.freeze({ name: "a", locale: "en" }), keep: 1 });
    const source = Object.freeze({ app: Object.freeze({ locale: "fr" }), added: true });
    const merged = deepMerge(target, source);
    expect(merged).toEqual({ app: { name: "a", locale: "fr" }, keep: 1, added: true });
    expect(target.app).toEqual({ name: "a", locale: "en" });
    expect(source.app).toEqual({ locale: "fr" });
  });

  it("replaces arrays and skips undefined source values", () => {
    const merged = deepMerge({ list: [1, 2, 3], level: "info" }, { list: [9], level: undefined });
    expect(merged).toEqual({ list: [9], level: "info" });
  });

  it("does not share array storage with the source", () => {
    const list = [1];
    const merged = deepMerge({}, { list });
    list.push(2);
    expect(merged).toEqual({ list: [1] });
  });
});
