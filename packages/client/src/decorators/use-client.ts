import { UseLayer } from "@effex/core";
import { Context } from "effect";
import type { UseClientOptions } from "../types/client.js";

export function UseClient<I, T>(options: {
  readonly token: Context.Key<I, T>;
  readonly client: UseClientOptions<T>["client"];
}): ReturnType<typeof UseLayer>;
export function UseClient<T>(options: UseClientOptions<T>): ReturnType<typeof UseLayer>;
export function UseClient<T>(options: UseClientOptions<T>) {
  if (
    !options ||
    (typeof options.token !== "symbol" &&
      typeof options.token !== "function" &&
      !Context.isKey(options.token))
  ) {
    throw new TypeError("UseClient requires an explicit class, symbol or Effect service token");
  }
  if (!options.client || typeof options.client.acquire !== "function") {
    throw new TypeError("UseClient requires a client definition");
  }
  return UseLayer({
    token: options.token,
    inject: options.client.inject ?? [],
    useEffect: options.client.acquire,
  });
}
