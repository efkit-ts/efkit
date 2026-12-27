import { LitElement } from "lit";
import { hookRuntime } from "../services/hook-runtime.js";

const installed = Symbol.for("efkit.lit.hooks.installed");

/**
 * Wraps LitElement's update so hooks called during render attach their reactive controllers to the
 * element. Controllers follow Lit's own connect, disconnect and update lifecycle.
 */
export function installLitHooks(): void {
  const proto = LitElement.prototype as unknown as Record<PropertyKey, unknown>;
  if (proto[installed]) {
    return;
  }
  proto[installed] = true;
  const originalUpdate = proto.update as (
    this: LitElement,
    changed: Map<PropertyKey, unknown>,
  ) => unknown;
  proto.update = function (this: LitElement, changed: Map<PropertyKey, unknown>) {
    return hookRuntime.runElement(this, false, () => originalUpdate.call(this, changed));
  };
}
