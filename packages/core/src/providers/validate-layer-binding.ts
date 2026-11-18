import { Context, Layer, Scope } from "effect";
import { CurrentLifecycle } from "../services/current-lifecycle.js";
import type { LayerBinding } from "./layer-context.js";
import type { Token } from "../types/core.js";

const executionServices = new Set([
  Scope.Scope.key,
  Layer.CurrentMemoMap.key,
  CurrentLifecycle.key,
]);

function assertWritableService(key: string, readonlyTokens: ReadonlySet<Token> | undefined): void {
  if (executionServices.has(key)) {
    throw new TypeError(`Execution service is read-only: ${key}`);
  }
  for (const token of readonlyTokens ?? []) {
    if (Context.isKey(token) && token.key === key) {
      throw new TypeError(`Application service is read-only: ${key}`);
    }
  }
}

export function validateLayerBinding(
  binding: LayerBinding,
  bindings: Iterable<LayerBinding>,
  readonlyTokens: ReadonlySet<Token> | undefined,
): void {
  if (!binding.provider.useLayer) {
    return;
  }
  if (!Context.isContext(binding.value)) {
    throw new TypeError("Native Layer must build a Context");
  }
  for (const key of binding.value.mapUnsafe.keys()) {
    assertWritableService(key, readonlyTokens);
    for (const previous of bindings) {
      if (
        previous.provider.token !== binding.provider.token &&
        previous.provider.useLayer &&
        previous.provider.useLayer !== binding.provider.useLayer &&
        Context.isContext(previous.value) &&
        previous.value.mapUnsafe.has(key)
      ) {
        throw new Error(`Duplicate Layer service: ${key}`);
      }
    }
  }
}
