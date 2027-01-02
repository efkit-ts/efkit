import { AnyLifecycle } from "@efkit/event-bus";
import type { EventLifecycle, MiddlewareRegistration } from "../types/events.js";
import type { middlewareCatalog } from "./middleware-catalog.js";

export function validateMiddlewareStages(
  uses: Iterable<MiddlewareRegistration>,
  lifecycles: ReadonlySet<EventLifecycle>,
  catalog: ReturnType<typeof middlewareCatalog>,
): void {
  for (const registration of uses) {
    const declared = catalog.methodsByMiddleware.get(registration.middleware);
    if (!declared) {
      throw new Error(`Missing middleware methods: ${registration.middleware.name}`);
    }
    if (
      !declared.has(AnyLifecycle) &&
      ![...declared.keys()].some((lifecycle) => lifecycles.has(lifecycle))
    ) {
      const stage = declared.values().next().value?.keys().next().value;
      throw new Error(`Unknown middleware stage: ${stage}`);
    }
  }
}
