import type {
  PhoneNumberInput,
  PhoneNumberOptions,
  PhoneNumberState,
} from "../types/phone-number.js";

/** Creates the local state a phone number control starts with. */
export function createPhoneNumberState(
  defaultValue?: PhoneNumberInput,
  options?: PhoneNumberOptions,
): PhoneNumberState {
  const input =
    typeof defaultValue === "string"
      ? { country: undefined, text: defaultValue }
      : defaultValue && typeof defaultValue === "object"
        ? { country: defaultValue.country, text: defaultValue.number ?? "" }
        : { country: undefined, text: "" };
  return {
    country: input.country ?? options?.defaultCountry,
    text: input.text,
  };
}
