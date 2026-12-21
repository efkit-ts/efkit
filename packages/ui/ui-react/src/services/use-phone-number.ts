import type {
  PhoneNumberControl,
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
import { useEffect, useState } from "react";

/** Local phone number state, parsing, formatting and validation, bound to React state. */
export function usePhoneNumber(
  defaultValue?: PhoneNumberInput,
  options?: PhoneNumberOptions,
): PhoneNumberControl {
  const [state, setState] = useState<PhoneNumberState>(() =>
    createPhoneNumberState(defaultValue, options),
  );
  const [library, setLibrary] = useState<PhoneNumberLibrary | undefined>(undefined);
  useEffect(() => {
    let active = true;
    void loadPhoneNumberLibrary()
      .then((loaded) => {
        if (active) {
          setLibrary(loaded);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  return createPhoneNumberControl(
    {
      get: () => state,
      update: (change) => setState(change),
      library: () => library,
    },
    options,
  );
}
