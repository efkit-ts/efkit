import type { LifecycleRunner } from "@efkit/core/contracts";
import { EventBus } from "../services/event-bus.js";

/** The bus constructor's own parameter types — one source of truth, no copies. */
type BusParameters = ConstructorParameters<typeof EventBus>;

/**
 * Declares the same inputs the module composition path passes to the bus
 * constructor: declaration routes, the lifecycle runner, optional owning
 * module, matcher entries, frozen handler groups and error-route plans.
 */
export interface PreparedBusOptions {
  readonly routes: BusParameters[0];
  readonly runner: LifecycleRunner;
  readonly module?: BusParameters[2];
  readonly matchers?: BusParameters[3];
  readonly groups?: BusParameters[4];
  readonly errors?: BusParameters[5];
  readonly operations?: BusParameters[6];
  readonly contexts?: BusParameters[7];
  readonly timeout?: BusParameters[8];
}

/**
 * Prepare an event bus from declarative parts — the same constructor the
 * module composition path drives, as a single parameterized seam. Handlers
 * pass as instances with a `handle` method; matchers bind the dispatch tiers
 * (text literals, patterns, transport identities); groups override ordered
 * dispatch for frozen handler arrays.
 */
export function prepareEventBus(options: PreparedBusOptions): EventBus {
  return new EventBus(
    options.routes as BusParameters[0],
    options.runner,
    options.module as BusParameters[2],
    (options.matchers ?? new Map()) as BusParameters[3],
    options.groups ?? [],
    options.errors as BusParameters[5],
    options.operations as BusParameters[6],
    options.contexts as BusParameters[7],
    options.timeout as BusParameters[8],
  );
}
