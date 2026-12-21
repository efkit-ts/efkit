import type {
  PhoneNumberInput,
  PhoneNumberLibrary,
  PhoneNumberOptions,
  PhoneNumberState,
} from "@efkit/ui/phone-number";
import {
  createPhoneNumberControl,
  createPhoneNumberState,
  loadPhoneNumberLibrary,
} from "@efkit/ui/phone-number";
import { beforeAll, describe, expect, it } from "vitest";

let library: PhoneNumberLibrary;

beforeAll(async () => {
  library = await loadPhoneNumberLibrary();
});

function createSource(
  defaultValue?: PhoneNumberInput,
  options?: PhoneNumberOptions,
  getLibrary: () => PhoneNumberLibrary | undefined = () => library,
) {
  let state: PhoneNumberState = createPhoneNumberState(defaultValue, options);
  return {
    get: () => state,
    update: (change: (state: PhoneNumberState) => PhoneNumberState) => {
      state = change(state);
    },
    library: getLibrary,
  };
}

function inputEvent(value: string) {
  return { currentTarget: { value } as unknown as EventTarget };
}

function changeEvent(value: string) {
  return { currentTarget: { value } as unknown as EventTarget };
}

describe("phone number control", () => {
  it("stays readable before libphonenumber-js loads", () => {
    const options = { defaultCountry: "VN" } as const;
    const source = createSource("901234567", options, () => undefined);
    const control = createPhoneNumberControl(source, options);
    expect(control.value()).toEqual({ country: "VN", number: "901234567" });
    expect(control.format()).toBe("901234567");
    expect(control.valid()).toBe(false);
    expect(control.number().getProps().value).toBe("901234567");
    expect(control.country().options()).toEqual([]);
  });

  it("formats national input as it is typed with AsYouType", () => {
    const source = createSource("", { defaultCountry: "US" });
    const control = createPhoneNumberControl(source, { defaultCountry: "US" });
    const expected = [
      ["4", "4"],
      ["41", "41"],
      ["415", "(415)"],
      ["4155", "(415) 5"],
      ["4155552671", "(415) 555-2671"],
    ] as const;
    for (const [typed, display] of expected) {
      control.number().getProps().onInput(inputEvent(typed));
      expect(control.number().getProps().value).toBe(display);
      expect(control.number().value()).toBe(display);
    }
    expect(control.value()).toEqual({ country: "US", number: "14155552671" });
    expect(control.valid()).toBe(true);
  });

  it("parses initial values and formats them in the requested format", () => {
    const options = { format: "E164", defaultCountry: "VN" } as const;
    const source = createSource("901234567", options);
    const control = createPhoneNumberControl(source, options);
    expect(control.value()).toEqual({ country: "VN", number: "84901234567" });
    expect(control.format()).toBe("+84901234567");
    expect(control.format("E.164")).toBe("+84901234567");
    expect(control.format("INTERNATIONAL")).toBe("+84 901 234 567");
    expect(control.format("NATIONAL")).toBe("0901 234 567");
    expect(control.format("RFC3966")).toBe("tel:+84901234567");
    expect(control.valid()).toBe(true);
  });

  it("accepts a stored value and updates through the number and country fields", () => {
    const options = { defaultCountry: "US" } as const;
    const source = createSource({ country: "VN", number: "84901234567" }, options);
    const control = createPhoneNumberControl(source, options);
    expect(control.value()).toEqual({ country: "VN", number: "84901234567" });
    expect(control.country().value()).toBe("VN");
    expect(control.country().options()).toContain("VN");
    expect(control.country().options()).toContain("US");
    expect(control.number().getProps().value).toBe("84 901 234 567");

    control.country().getProps().onChange(changeEvent("US"));
    control.number().getProps().onInput(inputEvent("4155552671"));
    expect(control.value()).toEqual({ country: "US", number: "14155552671" });
    expect(control.valid()).toBe(true);

    control.number().setValue("123");
    expect(control.valid()).toBe(false);
    expect(control.value()).toEqual({ country: "US", number: "1123" });
    expect(control.format()).toBe("+1123");

    control.country().setValue("VN");
    control.number().setValue("0901234567");
    expect(control.country().value()).toBe("VN");
    expect(control.value()).toEqual({ country: "VN", number: "84901234567" });
    expect(control.valid()).toBe(true);
  });

  it("keeps empty and unparseable values readable", () => {
    const options = { defaultCountry: "VN" } as const;
    const source = createSource("", options);
    const control = createPhoneNumberControl(source, options);
    expect(control.value()).toEqual({ country: "VN", number: "" });
    expect(control.format()).toBe("");
    expect(control.valid()).toBe(false);

    control.number().setValue("abc");
    expect(control.value()).toEqual({ country: "VN", number: "abc" });
    expect(control.format()).toBe("abc");
    expect(control.valid()).toBe(false);
    expect(control.number().getProps().value).toBe("");
  });
});
