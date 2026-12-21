import type {
  PhoneNumberControl,
  PhoneNumberInput,
  PhoneNumberLibrary,
  PhoneNumberOptions,
} from "@efkit/ui/phone-number";
import {
  createPhoneNumberControl,
  createPhoneNumberState,
  loadPhoneNumberLibrary,
} from "@efkit/ui/phone-number";
import { createRefKey, effect, track } from "ripple";

/** Local phone number state, parsing, formatting and validation, bound to Ripple state. */
export function usePhoneNumber(
  defaultValue?: PhoneNumberInput,
  options?: PhoneNumberOptions,
): PhoneNumberControl {
  const state = track(createPhoneNumberState(defaultValue, options));
  const library = track<PhoneNumberLibrary | undefined>(undefined);
  effect(() => {
    let active = true;
    void loadPhoneNumberLibrary()
      .then((loaded) => {
        if (active) {
          library.value = loaded;
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  });
  const control = createPhoneNumberControl(
    {
      get: () => state.value,
      update: (change) => {
        state.value = change(state.value);
      },
      library: () => library.value,
    },
    options,
  );
  const refKey = createRefKey();
  const numberField = control.number();
  const countryField = control.country();
  // Ripple's spread writes string values as attributes, so the refs keep the live
  // input and select properties in step with the state after hydration.
  const numberRef = (element: Element | null) => {
    if (!element || !("value" in element)) {
      return;
    }
    const input = element as HTMLInputElement;
    const value = numberField.value();
    if (input.value !== value) {
      input.value = value;
    }
  };
  const countryRef = (element: Element | null) => {
    if (!element || !("value" in element)) {
      return;
    }
    const select = element as HTMLSelectElement;
    const value = countryField.value() ?? "";
    if (select.value !== value) {
      select.value = value;
    }
  };
  return {
    ...control,
    number: () => ({
      ...numberField,
      getProps: () => ({ ...numberField.getProps(), [refKey]: numberRef }),
    }),
    country: () => ({
      ...countryField,
      getProps: () => ({ ...countryField.getProps(), [refKey]: countryRef }),
    }),
  };
}
