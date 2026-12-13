import { describe, expect, it } from "vitest";
import { format } from "../src/index.js";

describe("format", () => {
  it("interpolates repeated and nested values without interpreting replacement text", () => {
    const entity = { id: 42, customer: { id: "$&" } };
    expect(format("Order number: #{id}. Customer: {customer.id}; {id}", entity)).toBe(
      "Order number: #42. Customer: $&; 42",
    );
  });

  it("formats falsy values and reads properties from class instances", () => {
    class Customer {
      get name() {
        return "Ada";
      }
    }
    expect(
      format("{customer.name}: {count}, {active}", {
        customer: new Customer(),
        count: 0,
        active: false,
      }),
    ).toBe("Ada: 0, false");
  });

  it("evaluates JMESPath indexes, filters and projections", () => {
    const entity = {
      items: [
        { id: 1, name: "Pen" },
        { id: 2, name: "Book" },
      ],
    };
    expect(format("{items[0].name}: {items[?id == `2`].name | [0]}", entity)).toBe("Pen: Book");
    expect(format("{items[*].name}", entity)).toBe('["Pen","Book"]');
  });

  it("supports braces in JMESPath expressions and quoted values", () => {
    const entity = { items: [{ name: "}" }] };
    expect(format("{{names: items[?name == '}'].name}}", entity)).toBe('{"names":["}"]}');
  });

  it("renders object results as JSON", () => {
    expect(format("Customer: {customer}", { customer: { id: "c1" } })).toBe(
      'Customer: {"id":"c1"}',
    );
  });

  it("defaults missing and nullish values to empty strings", () => {
    expect(format("{missing}, {customer.id}, {value}", { customer: null, value: undefined })).toBe(
      ", , ",
    );
  });

  it("can preserve missing placeholders or throw with their path", () => {
    const entity = { customer: {} };
    expect(format("Customer: {customer.id}", entity, { missing: "preserve" })).toBe(
      "Customer: {customer.id}",
    );
    expect(() => format("Customer: {customer.id}", entity, { missing: "throw" })).toThrow(
      "customer.id",
    );
  });

  it("leaves empty and unmatched braces unchanged and reports invalid expressions", () => {
    expect(format("Nothing to replace", {})).toBe("Nothing to replace");
    expect(format("Empty: {}. Id: {id}. Unmatched: {", { id: 3 })).toBe(
      "Empty: {}. Id: 3. Unmatched: {",
    );
    expect(() => format("{items[}", { items: [] })).toThrow();
  });
});
