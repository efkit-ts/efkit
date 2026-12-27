import { LitElement } from "lit";
import { hookRuntime } from "../services/hook-runtime.js";

const installed = Symbol.for("efkit.lit.hooks.installed");

/** Patches LitElement's update/disconnect lifecycle so hooks work inside Efkit-rendered elements. */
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
  proto.update = function (
    this: LitElement & { __efkitLevel?: unknown },
    changed: Map<PropertyKey, unknown>,
  ) {
    if (this.__efkitLevel === undefined) {
      return originalUpdate.call(this, changed);
    }
    const result = hookRuntime.runElement(this, false, () => originalUpdate.call(this, changed));
    hookRuntime.commitElement(this);
    return result;
  };
  const originalDisconnected = proto.disconnectedCallback as (this: LitElement) => void;
  proto.disconnectedCallback = function (this: LitElement & { __efkitLevel?: unknown }) {
    if (this.__efkitLevel !== undefined) {
      hookRuntime.disposeElement(this);
    }
    return originalDisconnected?.call(this);
  };
}
