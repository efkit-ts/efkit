import { describe, expect, it } from "vitest";
import { slugify } from "../src/index.js";

describe("slugify", () => {
  it("transliterates accented names and creates lowercase slugs", () => {
    expect(slugify("  Hôtel Đà Nẵng!  ")).toBe("hotel-da-nang");
    expect(slugify("Ærø Łódź")).toBe("aero-lodz");
  });

  it("uses the chosen separator and handles empty input", () => {
    expect(slugify("Order Number 42", "_")).toBe("order_number_42");
    expect(slugify("One --- Two", "$&")).toBe("one$&two");
    expect(slugify("")).toBe("");
    expect(slugify("!!!")).toBe("");
  });
});
