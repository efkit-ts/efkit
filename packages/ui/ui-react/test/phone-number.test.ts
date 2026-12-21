import type { PhoneNumberInput, PhoneNumberOptions } from "@efkit/ui-react/phone-number";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { PhoneNumberProbe } from "./fixtures/phone-number.tsx";

const settle = () => new Promise((resolve) => setTimeout(resolve, 120));

let root: Root | undefined;
afterEach(() => {
  root?.unmount();
  root = undefined;
  document.body.innerHTML = "";
});

function mount(defaultValue?: PhoneNumberInput, options?: PhoneNumberOptions): HTMLElement {
  const target = document.body.appendChild(document.createElement("div"));
  root = createRoot(target);
  root.render(createElement(PhoneNumberProbe, { defaultValue, options }));
  return target;
}

const text = (target: HTMLElement, selector: string) =>
  target.querySelector(selector)?.textContent ?? null;
const value = (target: HTMLElement) => JSON.parse(text(target, ".phone-value") ?? "null");

function setInput(target: HTMLElement, next: string): void {
  const input = target.querySelector<HTMLInputElement>(".phone-number")!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, next);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function setSelect(target: HTMLElement, next: string): void {
  const select = target.querySelector<HTMLSelectElement>(".phone-country")!;
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, next);
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("React usePhoneNumber", () => {
  it("starts from a national value and exposes the parsed value, formats and validation", async () => {
    const target = mount("901234567", { format: "E164", defaultCountry: "VN" });
    await settle();
    expect(value(target)).toEqual({ country: "VN", number: "84901234567" });
    expect(text(target, ".phone-format")).toBe("+84901234567");
    expect(text(target, ".phone-intl")).toBe("+84 901 234 567");
    expect(text(target, ".phone-national")).toBe("0901 234 567");
    expect(text(target, ".phone-rfc3966")).toBe("tel:+84901234567");
    expect(text(target, ".phone-valid")).toBe("true");
    expect(text(target, ".phone-number-value")).toBe("901 234 567");
    expect(text(target, ".phone-country-value")).toBe("VN");
    expect(target.querySelector<HTMLInputElement>(".phone-number")!.value).toBe("901 234 567");
    expect(target.querySelector<HTMLSelectElement>(".phone-country")!.value).toBe("VN");
  });

  it("accepts a stored country and E.164 digits as the default value", async () => {
    const target = mount(
      { country: "VN", number: "84901234567" },
      { format: "INTERNATIONAL", defaultCountry: "US" },
    );
    await settle();
    expect(value(target)).toEqual({ country: "VN", number: "84901234567" });
    expect(text(target, ".phone-format")).toBe("+84 901 234 567");
    expect(text(target, ".phone-valid")).toBe("true");
    expect(text(target, ".phone-number-value")).toBe("84 901 234 567");
    expect(target.querySelector<HTMLSelectElement>(".phone-country")!.value).toBe("VN");
  });

  it("updates the value as the number and country change", async () => {
    const target = mount("", { defaultCountry: "VN" });
    await settle();
    expect(value(target)).toEqual({ country: "VN", number: "" });
    expect(text(target, ".phone-valid")).toBe("false");

    setSelect(target, "US");
    await settle();
    expect(text(target, ".phone-country-value")).toBe("US");

    setInput(target, "4155552671");
    await settle();
    expect(value(target)).toEqual({ country: "US", number: "14155552671" });
    expect(text(target, ".phone-format")).toBe("+14155552671");
    expect(text(target, ".phone-intl")).toBe("+1 415 555 2671");
    expect(text(target, ".phone-valid")).toBe("true");
    expect(text(target, ".phone-number-value")).toBe("(415) 555-2671");
    expect(target.querySelector<HTMLInputElement>(".phone-number")!.value).toBe("(415) 555-2671");

    setInput(target, "+84901234567");
    await settle();
    expect(value(target)).toEqual({ country: "VN", number: "84901234567" });
    expect(target.querySelector<HTMLSelectElement>(".phone-country")!.value).toBe("VN");
    expect(text(target, ".phone-valid")).toBe("true");
    expect(text(target, ".phone-number-value")).toBe("+84 901 234 567");
    expect(target.querySelector<HTMLInputElement>(".phone-number")!.value).toBe("+84 901 234 567");
  });

  it("reports invalid numbers and updates through the field setters", async () => {
    const target = mount("123", { defaultCountry: "US" });
    await settle();
    expect(text(target, ".phone-valid")).toBe("false");
    expect(value(target)).toEqual({ country: "US", number: "1123" });
    expect(text(target, ".phone-number-value")).toBe("1 23");

    target.querySelector<HTMLButtonElement>(".phone-set-number")!.click();
    await settle();
    expect(value(target)).toEqual({ country: "US", number: "10901234567" });
    expect(target.querySelector<HTMLInputElement>(".phone-number")!.value).toBe("0901234567");

    target.querySelector<HTMLButtonElement>(".phone-set-country")!.click();
    await settle();
    expect(text(target, ".phone-country-value")).toBe("VN");
    expect(value(target)).toEqual({ country: "VN", number: "84901234567" });
    expect(text(target, ".phone-valid")).toBe("true");
  });
});
