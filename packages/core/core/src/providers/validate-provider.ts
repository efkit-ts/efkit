import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import type { Provider } from "../types/core.js";
import { tokenName } from "./token-name.js";

const removed = ["useClass", "useValue", "useFactory", "useEffect", "inject"];

export function validateProvider(provider: Provider): void {
  const { token } = provider;
  if (typeof token !== "symbol" && typeof token !== "function" && !Context.isKey(token)) {
    throw new TypeError("Provider tokens must be classes, symbols or Effect service keys");
  }
  for (const key of removed) {
    if (key in provider) {
      throw new TypeError(
        `Provider ${tokenName(token)}: use "use" (a value, class or generator) or "useLayer"`,
      );
    }
  }
  if ("use" in provider === "useLayer" in provider) {
    throw new Error(`Provider ${tokenName(token)} must have exactly one binding`);
  }
  if ("useLayer" in provider && !Layer.isLayer(provider.useLayer)) {
    throw new TypeError("useLayer must be an Effect Layer");
  }
  const lifetime = (provider as { readonly lifetime?: unknown }).lifetime;
  if (lifetime !== undefined) {
    if (lifetime !== "singleton" && lifetime !== "request" && lifetime !== "transient") {
      throw new TypeError(
        `Provider ${tokenName(token)} lifetime must be "singleton", "request" or "transient"`,
      );
    }
    if (lifetime !== "singleton" && "useLayer" in provider) {
      throw new TypeError(`Provider ${tokenName(token)}: value and Layer providers are singletons`);
    }
    if (lifetime !== "singleton" && Context.isKey(token)) {
      throw new TypeError(
        `Provider ${tokenName(token)}: Effect service key providers are singletons`,
      );
    }
  }
}
