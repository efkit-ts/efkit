import type { PhoneNumberLibrary } from "../types/phone-number.js";

let loading: Promise<PhoneNumberLibrary> | undefined;

/** Loads `libphonenumber-js` on first use; the promise is shared by every caller. */
export function loadPhoneNumberLibrary(): Promise<PhoneNumberLibrary> {
  loading ??= import("libphonenumber-js").catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}
