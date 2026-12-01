import { metadata } from "@effex/core/extension";
import type {
  HandlerClass,
  MiddlewareClass,
  MiddlewareOptions,
  MiddlewareParameters,
  UnparameterizedMiddleware,
} from "../types/events.js";
import { middlewareRegistrations } from "../events/middleware-registrations.js";
import { eventMetadata } from "../metadata/metadata-keys.js";

/** Handler classes only. Declare module-level middleware in `EventModule` options. */
type Target = HandlerClass;

export function UseMiddleware<const C extends readonly MiddlewareClass[]>(
  ...classes: C & { [K in keyof C]: UnparameterizedMiddleware<C[K]> }
): (target: Target) => void;
export function UseMiddleware<const C extends readonly MiddlewareClass[]>(
  ...entries: [...C, Pick<MiddlewareOptions, "scope">] &
    [...{ [K in keyof C]: UnparameterizedMiddleware<C[K]> }, Pick<MiddlewareOptions, "scope">]
): (target: Target) => void;
export function UseMiddleware<C extends MiddlewareClass>(
  middleware: UnparameterizedMiddleware<C>,
  parameters: undefined,
  options: MiddlewareOptions,
): (target: Target) => void;
export function UseMiddleware<C extends MiddlewareClass>(
  middleware: C,
  parameters: MiddlewareParameters<InstanceType<NoInfer<C>>>,
  options?: MiddlewareOptions,
): (target: Target) => void;
export function UseMiddleware(...entries: unknown[]): (target: Target) => void {
  const registrations = middlewareRegistrations(entries);
  return (target: Target): void => {
    if (typeof target.prototype?.handle !== "function") {
      throw new TypeError(
        `UseMiddleware applies to handler classes; declare ${target.name}'s middleware in EventModule options.middleware`,
      );
    }
    for (const registration of [...registrations].reverse()) {
      metadata.add(eventMetadata.attached, target, registration, true);
    }
  };
}
