import type { CountryCode } from "libphonenumber-js";

/** The lazily imported `libphonenumber-js` module. */
export type PhoneNumberLibrary = typeof import("libphonenumber-js");

/** A phone number's country and E.164 digits without the leading `+`. */
export interface PhoneNumberValue {
  readonly country: CountryCode | undefined;
  readonly number: string;
}

/** A phone number accepted as the initial or assigned value. */
export type PhoneNumberInput =
  | string
  | {
      readonly country?: CountryCode | undefined;
      readonly number?: string | undefined;
    }
  | undefined;

/** A format `format()` accepts; `"E164"` is an alias of `"E.164"`. */
export type PhoneNumberFormat = "E164" | "E.164" | "INTERNATIONAL" | "NATIONAL" | "RFC3966";

/** What `usePhoneNumber` and `createPhoneNumberControl` take. */
export interface PhoneNumberOptions {
  /** The format `format()` returns when called without one; defaults to `"E164"`. */
  readonly format?: PhoneNumberFormat | undefined;
  /** The country used for national input and when no country can be parsed. */
  readonly defaultCountry?: CountryCode | undefined;
}

/** The structural event the generated props read. */
export interface PhoneNumberEvent {
  readonly currentTarget: EventTarget | null;
  readonly target?: EventTarget | null;
}

/** Props for the phone number text input. */
export interface PhoneNumberInputProps {
  readonly type: "tel";
  readonly value: string;
  onInput(this: void, event: PhoneNumberEvent): void;
}

/** Props for the country select. */
export interface PhoneNumberCountryProps {
  readonly value: CountryCode | "";
  onChange(this: void, event: PhoneNumberEvent): void;
}

/** The phone number input field: its text, setter and native props. */
export interface PhoneNumberNumberField {
  value(this: void): string;
  setValue(this: void, value: string): void;
  getProps(this: void): PhoneNumberInputProps;
}

/** The country field: its country, setter, country options and native props. */
export interface PhoneNumberCountryField {
  value(this: void): CountryCode | undefined;
  setValue(this: void, value: CountryCode | undefined): void;
  /** Supported country codes once `libphonenumber-js` has loaded; empty before then. */
  options(this: void): readonly CountryCode[];
  getProps(this: void): PhoneNumberCountryProps;
}

/** The phone number control returned by the hook. */
export interface PhoneNumberControl {
  value(this: void): PhoneNumberValue;
  format(this: void, format?: PhoneNumberFormat): string;
  valid(this: void): boolean;
  number(this: void): PhoneNumberNumberField;
  country(this: void): PhoneNumberCountryField;
}

/** The local state a control reads and updates. */
export interface PhoneNumberState {
  readonly country: CountryCode | undefined;
  readonly text: string;
}

/** Where a control reads and writes its state; hooks bind it to local state. */
export interface PhoneNumberStateSource {
  get(this: void): PhoneNumberState;
  update(this: void, change: (state: PhoneNumberState) => PhoneNumberState): void;
  library(this: void): PhoneNumberLibrary | undefined;
}
