import type { ModuleClass } from "@efkit/core/contracts";
import { UseModule } from "@efkit/core";
import { applyDecorators, metadata } from "@efkit/core/extension";
import { Schema } from "effect";
import type { DispatcherOptions, DispatcherRegistration } from "../types/dispatcher.js";
import type { HandlerClass } from "../types/events.js";
import { DispatcherModule } from "../dispatcher.module.js";
import { EventModule } from "../event.module.js";
import { DispatcherLifecycle } from "../events/dispatcher-lifecycle.js";
import { dispatcherValidation } from "../events/dispatcher-validation.js";
import { eventMetadata } from "../metadata/metadata-keys.js";

export function UseDispatcher<const R extends readonly (DispatcherRegistration | HandlerClass)[]>(
  options: DispatcherOptions<R>,
): (target: ModuleClass) => void {
  if (!options || !Array.isArray(options.handlers)) {
    throw new TypeError("Dispatcher requires a handlers array");
  }
  // An omitted lifecycle takes the default; `null` is not a lifecycle and is rejected below.
  const { lifecycle = DispatcherLifecycle } = options;
  if (!lifecycle || !Array.isArray(lifecycle.before) || !lifecycle.before.includes("validate")) {
    throw new TypeError("Dispatcher lifecycle requires a before validate stage");
  }
  const schemas = new Map<HandlerClass, Schema.Constraint>();
  const add = (handler: HandlerClass, schema: Schema.Constraint) => {
    if (schemas.has(handler)) {
      throw new Error("Dispatcher handler is registered more than once");
    }
    schemas.set(handler, schema);
  };
  const registrations: readonly (DispatcherRegistration | HandlerClass)[] = options.handlers;
  for (const registration of registrations) {
    if (typeof registration === "function") {
      const declared = metadata.get(eventMetadata.action, registration);
      if (!declared) {
        throw new TypeError(
          `${registration.name} must be marked with @Action() or registered with a schema`,
        );
      }
      add(registration, declared);
      continue;
    }
    if (
      !registration ||
      typeof registration.handler !== "function" ||
      !Schema.isSchema(registration.schema)
    ) {
      throw new TypeError("Dispatcher handlers require a class and schema");
    }
    add(registration.handler, registration.schema);
  }
  const handlers = [...schemas.keys()];
  const middleware = [
    ...(handlers.length ? [dispatcherValidation(lifecycle, schemas)] : []),
    ...(options.middleware ?? []),
  ];
  return applyDecorators(
    UseModule(
      EventModule.configure({
        handlers,
        lifecycle,
        ...(middleware.length ? { middleware } : {}),
        ...(options.errorHandlers === undefined ? {} : { errorHandlers: options.errorHandlers }),
      }),
      { shared: true },
    ),
    UseModule(DispatcherModule.configure({ handlers }), { shared: true }),
  );
}
