import { metadata } from "@effex/core/extension";
import { eventMetadata } from "../metadata/metadata-keys.js";
import type { ModuleClass } from "@effex/core/contracts";
import type { HandlerClass, MiddlewareClass, MiddlewareOptions } from "../types/events.js";

type Target = HandlerClass | ModuleClass;

export function UseMiddleware(...classes: MiddlewareClass[]): (target: Target) => void;
export function UseMiddleware(
  ...entries: [...MiddlewareClass[], MiddlewareOptions]
): (target: Target) => void;
export function UseMiddleware(
  ...entries: (MiddlewareClass | MiddlewareOptions)[]
): (target: Target) => void {
  const last = entries.at(-1);
  const options = typeof last === "object" && last !== null ? last : undefined;
  const classes = options ? entries.slice(0, -1) : entries;
  if (
    options &&
    (!classes.length ||
      Object.keys(options).some((key) => key !== "scope") ||
      (options.scope !== undefined && options.scope !== "local" && options.scope !== "global"))
  ) {
    throw new TypeError("UseMiddleware requires middleware classes and a valid scope");
  }
  if (classes.some((item) => typeof item !== "function")) {
    throw new TypeError("UseMiddleware requires middleware classes");
  }
  return (target: Target): void => {
    for (const item of [...classes].reverse()) {
      if (typeof item !== "function")
        throw new TypeError("UseMiddleware requires middleware classes");
      metadata.add(
        eventMetadata.attached,
        target,
        {
          middleware: item,
          scope: options?.scope ?? "local",
        },
        true,
      );
    }
  };
}
