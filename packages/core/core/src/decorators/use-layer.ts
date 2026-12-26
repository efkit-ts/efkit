import type * as Context from "effect/Context";
import type * as Layer from "effect/Layer";
import type { ModuleClass, Provider, ServiceClass, Token } from "../types/core.js";
import { coreMetadata } from "../metadata/metadata-keys.js";
import { metadata } from "../metadata/metadata.js";
import { normalizeLayer } from "../providers/normalize-layer.js";

function register<T>(provider: Provider<T>): (target: ModuleClass) => void {
  return (target) =>
    metadata.add(coreMetadata.imports, target, { kind: "provider", provider }, true);
}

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
  return register(normalizeLayer(input, value));
}
