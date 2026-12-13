import type { LifecycleStore } from "@efkit/core/contracts";
import type { ErrorDispatchOptions, EventBus, EventContext } from "@efkit/events";
import { Effect } from "effect";
import type { ChangeOptions, Tracked } from "../types/change.js";
import type { Delivery, Notified } from "./plan-batch.js";
import type { HandlerPlan, PlannedEvent } from "./plan-handlers.js";
import { EventChangeSets } from "./event-change-sets.js";
import { planBatch } from "./plan-batch.js";
import { track } from "./track.js";

/** A handler's route as the bus binds it once: the compiled dispatch, and where a failure is reported. */
interface Route {
  readonly dispatch: (
    context: (store: LifecycleStore) => object,
  ) => Effect.Effect<unknown, unknown>;
  readonly errors: ErrorDispatchOptions;
}

/**
 * Tracks application objects and notifies the handlers registered for it.
 * `ChangeTrackerModule` binds the application's tracker, which serves every
 * `@UseChangeTracker` that names no `tracker` token: resolve it with
 * `serviceKey(ChangeTrackerService)`. A registration that names a token gets
 * its own tracker, which notifies only the handlers of that registration.
 */
export class ChangeTrackerService {
  readonly #handlers: readonly HandlerPlan[];
  /** Each event any handler waits for, once, in declaration order. */
  readonly #events: readonly PlannedEvent[];
  #bus: EventBus | undefined;
  #routes: ReadonlyMap<HandlerPlan, Route> | undefined;

  /** @param handlers - The registered handlers, as `planHandlers` read them. */
  constructor(handlers: readonly HandlerPlan[]) {
    this.#handlers = handlers;
    this.#events = [
      ...new Map(
        handlers.flatMap((plan) => plan.events.map((event) => [event.id, event] as const)),
      ).values(),
    ];
  }

  /**
   * Binds each handler to its compiled route on the bus, so that a notification
   * runs the handler without a lookup. `ChangeTrackerModule` calls it when the
   * application starts.
   */
  connect(bus: EventBus): void {
    this.#bus = bus;
    this.#routes = new Map(
      this.#handlers.map((plan) => {
        const options = { source: "change", module: plan.owner };
        return [
          plan,
          {
            // The context factory builds the handler's context; the bus binds it as an event.
            dispatch: bus.prepareContextDispatch<EventContext<unknown>>(
              plan.handler,
              options,
            ) as Route["dispatch"],
            errors: { ...options, step: "change.handle" },
          },
        ];
      }),
    );
  }

  /** Returns a working copy of `entity` whose mutations its change records. */
  track<T extends object>(entity: T, options?: ChangeOptions<T>): Tracked<T>;
  /** Starts the change of an entity that does not exist yet; `$create` supplies it. */
  track<T extends object>(entity: null | undefined, options?: ChangeOptions<T>): Tracked<T>;
  track(entity: object | null | undefined, options?: ChangeOptions<object>): Tracked<object> {
    return track(entity, options);
  }

  /**
   * Notifies the handlers of `notified`: tracked copies, which contribute
   * their change when they have anything to notify, or change sets given as
   * they are. The batch is taken when the Effect runs, so a change made after
   * that point is not seen. Handlers run one after another, in the order they
   * were registered, and the first failure ends the batch: it reaches the
   * module's error handlers and then the caller with its identity.
   */
  notifyEffect<C = unknown>(
    notified: readonly Notified[],
    context: C,
  ): Effect.Effect<void, unknown> {
    return Effect.suspend(() => {
      const bus = this.#bus;
      const routes = this.#routes;
      if (bus === undefined || routes === undefined) {
        return Effect.die(
          new Error(
            "Change handlers are not connected: notify runs once the application has started",
          ),
        );
      }
      // A predicate may throw anything; the failure keeps its identity.
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      const plan = Effect.try({
        try: () => planBatch(this.#events, this.#handlers, notified),
        catch: (error) => error,
      });
      return Effect.flatMap(plan, (deliveries) =>
        Effect.forEach(
          deliveries,
          (delivery) =>
            Effect.suspend(() => deliver(bus, routes.get(delivery.plan)!, delivery, context)),
          { discard: true },
        ),
      );
    });
  }

  /** The Promise-facing `notifyEffect`: for code that cannot run an Effect. */
  notify<C = unknown>(notified: readonly Notified[], context: C): Promise<void> {
    return Effect.runPromise(this.notifyEffect(notified, context));
  }
}

/** Runs one handler on its change, as an event of the handler's module. A failure reaches the module's error handlers first. */
function deliver(
  bus: EventBus,
  route: Route,
  delivery: Delivery,
  context: unknown,
): Effect.Effect<void> {
  const { input, matched } = delivery;
  const dispatch = route.dispatch((store) =>
    input instanceof EventChangeSets
      ? { input, changes: input, context, store, result: undefined }
      : { input, change: input, matched, context, store, result: undefined },
  );
  return Effect.catchCause(dispatch, (cause) =>
    bus.reportError(cause, route.errors),
  ) as Effect.Effect<void>;
}
