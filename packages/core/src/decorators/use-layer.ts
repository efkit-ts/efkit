import { Context, Layer } from "effect";
import { createToken } from "@effex/utils";
import { UseProvider } from "./use-provider.js";
import type { ModuleClass, Provider, ServiceClass, Token } from "../types/core.js";

export function UseLayer<O, E, R>(layer: Layer.Layer<O, E, R>): (target: ModuleClass) => void;
export function UseLayer<I, T>(
  token: Context.Key<I, T>,
  value: NoInfer<T>,
): (target: ModuleClass) => void;
export function UseLayer<S extends Context.Key<unknown, unknown>>(
  provider: { readonly token: S } & NoInfer<Provider<S["Service"]>>,
): (target: ModuleClass) => void;
export function UseLayer<T>(token: Token<T>, value: NoInfer<T>): (target: ModuleClass) => void;
export function UseLayer<T>(service: ServiceClass<T>): (target: ModuleClass) => void;
export function UseLayer<T>(provider: Provider<T>): (target: ModuleClass) => void;
export function UseLayer<T>(
  input: Token<T> | Provider<T> | Layer.Layer<never, unknown, unknown>,
  ...value: [] | [T]
): (target: ModuleClass) => void {
  if (value.length) return UseProvider(input as Token<T>, value[0]);
  if (Layer.isLayer(input))
    return UseProvider({
      token: createToken<Context.Context<never>>("effex/native-layer"),
      useLayer: input,
    });
  return UseProvider(input as Provider<T>);
}
