import type { CountryCode, NumberFormat } from "libphonenumber-js";
import type {
  PhoneNumberControl,
  PhoneNumberCountryField,
  PhoneNumberCountryProps,
  PhoneNumberEvent,
  PhoneNumberFormat,
  PhoneNumberInputProps,
  PhoneNumberLibrary,
  PhoneNumberNumberField,
  PhoneNumberOptions,
  PhoneNumberState,
  PhoneNumberStateSource,
  PhoneNumberValue,
} from "../types/phone-number.js";

function normalizeFormat(format: PhoneNumberFormat | undefined): NumberFormat {
  if (format === undefined || format === "E164" || format === "E.164") {
    return "E.164";
  }
  if (format === "INTERNATIONAL" || format === "NATIONAL" || format === "RFC3966") {
    return format;
  }
  throw new Error(`Unknown phone number format: ${String(format)}`);
}

function readEventValue(event: PhoneNumberEvent): string {
  const target = event.currentTarget ?? event.target ?? null;
  if (!target || typeof target !== "object") {
    return "";
  }
  const value = (target as { readonly value?: unknown }).value;
  return typeof value === "string" ? value : "";
}

function readCountry(
  library: PhoneNumberLibrary | undefined,
  event: PhoneNumberEvent,
): CountryCode | undefined {
  const value = readEventValue(event);
  if (value === "") {
    return undefined;
  }
  return library && !library.isSupportedCountry(value) ? undefined : (value as CountryCode);
}

function displayText(library: PhoneNumberLibrary | undefined, state: PhoneNumberState): string {
  if (!library) {
    return state.text;
  }
  const country =
    state.country && library.isSupportedCountry(state.country) ? state.country : undefined;
  return new library.AsYouType(country).input(state.text);
}

/** Binds the phone number helpers to a local state source without owning any state. */
export function createPhoneNumberControl(
  source: PhoneNumberStateSource,
  options?: PhoneNumberOptions,
): PhoneNumberControl {
  const parse = (library: PhoneNumberLibrary | undefined, state: PhoneNumberState) => {
    if (!library) {
      return undefined;
    }
    const country =
      state.country && library.isSupportedCountry(state.country) ? state.country : undefined;
    return library.parsePhoneNumberFromString(state.text, country);
  };

  const countryOf = (state: PhoneNumberState): CountryCode | undefined =>
    parse(source.library(), state)?.country ?? state.country;

  const numberField: PhoneNumberNumberField = {
    value: () => displayText(source.library(), source.get()),
    setValue: (value) => source.update((state) => ({ ...state, text: value })),
    getProps: (): PhoneNumberInputProps => ({
      type: "tel",
      value: displayText(source.library(), source.get()),
      onInput: (event) => {
        const text = readEventValue(event);
        source.update((state) => ({ ...state, text }));
      },
    }),
  };

  const countryField: PhoneNumberCountryField = {
    value: () => countryOf(source.get()),
    setValue: (country) => source.update((state) => ({ ...state, country })),
    options: () => source.library()?.getCountries() ?? [],
    getProps: (): PhoneNumberCountryProps => ({
      value: countryOf(source.get()) ?? "",
      onChange: (event) => {
        const country = readCountry(source.library(), event);
        source.update((state) => ({ ...state, country }));
      },
    }),
  };

  return {
    value: (): PhoneNumberValue => {
      const state = source.get();
      const parsed = parse(source.library(), state);
      return {
        country: parsed?.country ?? state.country,
        number: parsed ? parsed.number.slice(1) : state.text,
      };
    },
    format: (format) => {
      const state = source.get();
      const parsed = parse(source.library(), state);
      return parsed ? parsed.format(normalizeFormat(format ?? options?.format)) : state.text;
    },
    valid: () => parse(source.library(), source.get())?.isValid() ?? false,
    number: () => numberField,
    country: () => countryField,
  };
}
