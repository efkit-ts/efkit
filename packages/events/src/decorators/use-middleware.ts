import { metadata } from "@effex/core/extension";
import { eventMetadata } from "../metadata/metadata-keys.js";
import { middlewareRegistrations } from "../events/middleware-registrations.js";
import type { ModuleClass } from "@effex/core/contracts";
import type {
  HandlerClass,
  MiddlewareClass,
  MiddlewareOptions,
  MiddlewareParameters,
  UnparameterizedMiddleware,
} from "../types/events.js";

type Target = HandlerClass | ModuleClass;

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
    for (const registration of [...registrations].reverse()) {
      metadata.add(eventMetadata.attached, target, registration, true);
    }
  };
}
