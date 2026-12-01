import { createToken } from "@effex/utils";
import { Context, Layer } from "effect";
import type { Provider, ServiceClass, Token } from "../types/core.js";

export function normalizeLayer<T>(
  input: Token<T> | Provider<T> | Layer.Layer<never, unknown, unknown>,
  value: [] | [T],
): Provider<T> {
  if (value.length) {
    if (typeof input !== "symbol" && typeof input !== "function" && !Context.isKey(input)) {
      throw new TypeError("UseLayer requires a class, symbol or Effect service key");
    }
    return { token: input, useValue: value[0] };
  }
  if (Layer.isLayer(input)) {
    return {
      token: createToken<Context.Context<never>>("effex/native-layer"),
      useLayer: input,
    };
  }
  if (Context.isKey(input)) {
    throw new TypeError("Effect service keys require an explicit provider binding");
  }
  if (typeof input === "function") {
    const service = input as ServiceClass<T>;
    return { token: service, useClass: service };
  }
  if (typeof input !== "object" || input === null || !("token" in input)) {
    throw new TypeError("UseLayer requires a provider descriptor");
  }
  return input;
}
