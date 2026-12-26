import { createToken } from "@efkit/utils";
import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import type { Provider, ServiceClass, Token } from "../types/core.js";
import { classifyInput } from "../runtime/classify-input.js";

export function normalizeLayer<T>(
  input: Token<T> | Provider<T> | Layer.Layer<never, unknown, unknown>,
  value: [] | [T],
): Provider<T> {
  if (value.length) {
    if (typeof input !== "symbol" && typeof input !== "function" && !Context.isKey(input)) {
      throw new TypeError("UseLayer requires a class, symbol or Effect service key");
    }
    // The second argument is always the value itself, even when it is a class or a generator.
    const bound = value[0];
    return classifyInput(bound, "use").kind === "value"
      ? { token: input, use: bound }
      : {
          token: input,
          use: function* () /* NOSONAR: binds a function as a value */ {
            return bound;
          },
        };
  }
  if (Layer.isLayer(input)) {
    return {
      token: createToken<Context.Context<never>>("efkit/native-layer"),
      useLayer: input,
    };
  }
  if (Context.isKey(input)) {
    throw new TypeError("Effect service keys require an explicit provider binding");
  }
  if (typeof input === "function") {
    const service = input as ServiceClass<T>;
    return { token: service, use: service };
  }
  if (typeof input !== "object" || input === null || !("token" in input)) {
    throw new TypeError("UseLayer requires a provider descriptor");
  }
  return input;
}
