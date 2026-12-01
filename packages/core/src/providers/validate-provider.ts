import { Context, Layer } from "effect";
import type { Provider } from "../types/core.js";
import { tokenName } from "./token-name.js";

const bindingKinds = ["useClass", "useValue", "useFactory", "useEffect", "useLayer"];

export function validateProvider(provider: Provider): void {
  if (
    typeof provider.token !== "symbol" &&
    typeof provider.token !== "function" &&
    !Context.isKey(provider.token)
  ) {
    throw new TypeError("Provider tokens must be classes, symbols or Effect service keys");
  }
  let bindings = 0;
  for (const key of bindingKinds) {
    if (key in provider && ++bindings > 1) {
      break;
    }
  }
  if (bindings !== 1) {
    throw new Error(`Provider ${tokenName(provider.token)} must have exactly one binding`);
  }
  if ("useLayer" in provider && !Layer.isLayer(provider.useLayer)) {
    throw new TypeError("useLayer must be an Effect Layer");
  }
  if ("useClass" in provider && typeof provider.useClass !== "function") {
    throw new TypeError(`Class provider ${tokenName(provider.token)} must reference a class`);
  }
  if ("useFactory" in provider && typeof provider.useFactory !== "function") {
    throw new TypeError(`Factory provider ${tokenName(provider.token)} must be a function`);
  }
  if ("useEffect" in provider && typeof provider.useEffect !== "function") {
    throw new TypeError(`Effect provider ${tokenName(provider.token)} must be a function`);
  }
  if ("inject" in provider && provider.inject !== undefined) {
    if (
      !Array.isArray(provider.inject) ||
      provider.inject.some(
        (token) =>
          typeof token !== "symbol" && typeof token !== "function" && !Context.isKey(token),
      )
    ) {
      throw new TypeError(`Provider ${tokenName(provider.token)} inject must contain valid tokens`);
    }
  }
}
