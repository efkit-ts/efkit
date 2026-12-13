import type { ModuleClass } from "@efkit/core/contracts";
import { UseModule } from "@efkit/core";
import { applyDecorators } from "@efkit/core/extension";
import { Schema } from "effect";
import type { DispatcherOptions, DispatcherRegistration } from "../types/dispatcher.js";
import { DispatcherModule } from "../dispatcher.module.js";
import { EventModule } from "../event.module.js";
import { DispatcherLifecycle } from "../events/dispatcher-lifecycle.js";
import { dispatcherValidation } from "../events/dispatcher-validation.js";

export function UseDispatcher<const R extends readonly DispatcherRegistration[]>(
  options: DispatcherOptions<R>,
): (target: ModuleClass) => void {
  if (!options || !Array.isArray(options.handlers)) {
    throw new TypeError("Dispatcher requires a handlers array");
  }
  const lifecycle = options.lifecycle === undefined ? DispatcherLifecycle : options.lifecycle;
  if (!lifecycle || !Array.isArray(lifecycle.before) || !lifecycle.before.includes("validate")) {
    throw new TypeError("Dispatcher lifecycle requires a before validate stage");
  }
  const schemas = new Map<DispatcherRegistration["handler"], Schema.Constraint>();
  const registrations: readonly DispatcherRegistration[] = options.handlers;
  for (const registration of registrations) {
    if (
      !registration ||
      typeof registration.handler !== "function" ||
      !Schema.isSchema(registration.schema)
    ) {
      throw new TypeError("Dispatcher handlers require a class and schema");
    }
    const { handler, schema } = registration;
    if (schemas.has(handler)) {
      throw new Error("Dispatcher handler is registered more than once");
    }
    schemas.set(handler, schema);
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
