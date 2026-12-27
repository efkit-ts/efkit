import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import * as Scope from "effect/Scope";
import type { Token } from "../types/core.js";
import type { LayerBinding } from "./layer-context.js";
import { CurrentLifecycle } from "../services/current-lifecycle.js";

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
  if (!("useLayer" in binding.provider)) {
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
        "useLayer" in previous.provider &&
        "useLayer" in binding.provider &&
        previous.provider.useLayer !== binding.provider.useLayer &&
        Context.isContext(previous.value) &&
        previous.value.mapUnsafe.has(key)
      ) {
        throw new Error(`Duplicate Layer service: ${key}`);
      }
    }
  }
}
