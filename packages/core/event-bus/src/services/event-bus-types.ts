import type { LifecycleExecution, LifecycleStore, ModuleClass } from "@efkit/core/contracts";
import type * as Effect from "effect/Effect";
import type { EventPattern } from "../events/event-pattern.js";
import type {
  EventContext,
  EventOrder,
  EventParams,
  EventDispatchOptions,
  EventHandler,
  EventKey,
  EventPredicate,
  Route,
} from "../types/events.js";

export interface PendingDispatch {
  completion?: Promise<PromiseSettledResult<unknown>>;
  settle?: (result: PromiseSettledResult<unknown>) => void;
}

export interface DispatchRoute<C extends EventContext<unknown> = EventContext<unknown>> {
  readonly name: string;
  readonly execute: LifecycleExecution<C>;
  /** The handler's execution budget in milliseconds; a dispatch option may shorten it. */
  readonly timeout?: number | undefined;
  /** The module whose Effect context the route runs in. */
  readonly owner?: ModuleClass | undefined;
}

export type BoundRoute<C extends EventContext<unknown> = EventContext<unknown>> = Omit<
  Route<C>,
  "handler"
> & {
  readonly handle: (this: void, context: C) => ReturnType<Route<C>["handler"]["handle"]>;
};

export type ContextInherit = (own: object, parent: EventContext<unknown>) => object;

export type Action<C extends EventContext<unknown> = EventContext<unknown>> = (
  context: (store: LifecycleStore) => Omit<C, "event" | "module">,
  options?: EventDispatchOptions,
  inherit?: ContextInherit,
  params?: EventParams,
) => Effect.Effect<unknown, unknown>;

export interface Candidate extends EventOrder {
  readonly action: Action;
  readonly matches: EventPredicate;
  readonly text?: string;
  readonly event?: EventKey;
  /** Compiled declaration when matched through the pattern tier. */
  readonly pattern?: EventPattern;
  /** Selected bundle: action plus everything dispatch needs, no re-lookup. */
  readonly prepared: Prepared;
}

/** A selected handler with everything dispatch needs: no re-lookup after selection. */
export interface Prepared {
  readonly action: Action;
  readonly declared: EventKey;
  /** Compiled child lifecycle for owned dispatch; memoized on first use. */
  readonly child: () => DispatchRoute | undefined;
  /** Pattern parameters when selected through the pattern tier. */
  readonly params?: EventParams;
}

export type Select = (value: unknown, initial?: Prepared) => Prepared | undefined;

export interface ErrorPlans {
  readonly root: ModuleClass;
  readonly routes: ReadonlyMap<
    ModuleClass,
    readonly {
      readonly handler: EventHandler<unknown>;
      readonly matches: EventPredicate;
    }[]
  >;
}
