import type { LifecycleStore, ModuleEffectContext, OperationScope } from "@efkit/core/contracts";
import type * as Fiber from "effect/Fiber";
import { ApplicationConfig } from "@efkit/core";
import { LifecycleRunner } from "@efkit/core/contracts";
import { CurrentLifecycleContext, prepareTrace } from "@efkit/core/runtime";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import { SecureRandom } from "effect/crypto";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as LogLevel from "effect/LogLevel";
import * as Tracer from "effect/Tracer";
import type { EventContext, EventDispatchOptions, EventKey, EventParams } from "../types/events.js";
import type { Action, BoundRoute, DispatchRoute, PendingDispatch } from "./event-bus-types.js";
import { applyDeadline } from "../events/apply-deadline.js";
import { CurrentDeadline } from "../events/current-deadline.js";
import { DispatchEvent } from "../events/dispatch-event.js";
import { eventName } from "../events/event-name.js";
import { toBudget } from "../events/to-budget.js";
import { eventContext } from "./event-bus-context.js";

function observesDispatch(cache: Fiber.Fiber.Cache): boolean {
  return (
    !LogLevel.isGreaterThan(cache.minimumLogLevel, "Debug") ||
    (cache.tracerEnabled && cache.tracer !== undefined && cache.tracer !== Tracer.nativeTracer)
  );
}

const currentClock = Clock.Clock;

/** Binds `event` and `module` to a freshly created context. */
function bindEvent(child: object, event: DispatchEvent, options: EventDispatchOptions | undefined) {
  Object.defineProperty(child, "event", {
    value: event.attach(child as { input: unknown }),
    enumerable: true,
  });
  Object.defineProperty(child, "module", { value: options?.module, enumerable: true });
}

function invocationId(): string {
  const crypto = globalThis.crypto;
  return typeof crypto?.randomUUID === "function"
    ? crypto.randomUUID()
    : SecureRandom.uuidV4Unsafe();
}

/** Compiles routes and runs them with deadlines, owner context projection and drain tracking. */
export class EventRouteRuntime {
  readonly #pending = new Set<PendingDispatch>();
  readonly #traceDispatch = prepareTrace("efkit.event.dispatch", () => Context.empty());

  constructor(
    private readonly runner: LifecycleRunner,
    private readonly contexts: ModuleEffectContext | undefined,
    private readonly operations: OperationScope | undefined,
    private readonly isClosed: () => boolean,
  ) {}

  compile<C extends EventContext<unknown>>(name: string, route: BoundRoute<C>) {
    return this.runner.compile<C>({
      name: `event:${name}`,
      stages: [
        ...route.before,
        { name: "handle", captureResult: true, hooks: [route.handle] },
        ...route.after,
      ],
    });
  }

  bind<C extends EventContext<unknown> = EventContext<unknown>>(
    event: EventKey,
    route?: DispatchRoute<C>,
  ): Action<C> {
    return (context, options, inherit, params) =>
      this.#runRoute(route, event, context, options, inherit, params);
  }

  /**
   * Run a message route as an owned child of `parent` on the current fiber:
   * one metadata object and context, fresh store and scope, no generic-dispatch
   * wrapper. Reuses the compiled lifecycle; failures keep the route's identity.
   */
  dispatchChildRoute<C extends EventContext<unknown>>(
    route: DispatchRoute,
    parent: EventContext<unknown>,
    context: (store: LifecycleStore) => Omit<C, "event" | "module">,
    options: EventDispatchOptions | undefined,
    params: EventParams | undefined,
  ) {
    return Effect.withFiber((fiber) => {
      if (this.isClosed()) {
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        return Effect.fail(new Error("EventBus is shut down"));
      }
      const now = fiber.getRef(currentClock).currentTimeMillisUnsafe();
      const event = DispatchEvent.create(
        invocationId(),
        route.name,
        options,
        parent.event,
        now,
        fiber.getRef(ApplicationConfig).app?.name,
      );
      let budget: number | undefined;
      if (options?.timeout !== undefined) {
        try {
          budget = toBudget(options.timeout, "Event dispatch timeout");
        } catch (error) {
          return Effect.fail(error);
        }
      }
      const execution = this.#owned(
        route,
        route.execute((store) => {
          const child = eventContext.adoptContext(context(store), parent);
          Object.defineProperty(child, "parent", { value: parent, enumerable: true });
          bindEvent(child, event, options);
          if (params !== undefined) {
            Object.defineProperty(child, "params", { value: params, enumerable: true });
          }
          return child as C;
        }),
      );
      // A child shares the caller's operation; a budget may only shorten the inherited deadline.
      return budget === undefined && route.timeout === undefined
        ? execution
        : applyDeadline(
            execution,
            route.name,
            now,
            fiber.getRef(CurrentDeadline),
            budget,
            route.timeout,
          );
    });
  }

  /**
   * Runs a route in its owner's Effect context when the owner sees Effect-key
   * providers or native Layers. Called inside the operation and deadline
   * wrappers, so what they install is part of the context being projected.
   */
  #owned<C extends EventContext<unknown>>(
    route: DispatchRoute<C>,
    execution: Effect.Effect<unknown, unknown>,
  ): Effect.Effect<unknown, unknown> {
    const contexts = this.contexts;
    const owner = route.owner;
    if (contexts === undefined || owner === undefined || !contexts.affects(owner)) {
      return execution; // the owner sees no capability key: existing path
    }
    return Effect.updateContext(
      execution,
      (incoming) => contexts.project(owner, incoming) ?? incoming,
    );
  }

  #runRoute<C extends EventContext<unknown>>(
    route: DispatchRoute<C> | undefined,
    event: EventKey,
    context: (store: LifecycleStore) => Omit<C, "event" | "module">,
    options: EventDispatchOptions | undefined,
    inherit = eventContext.copyContext,
    params?: EventParams,
  ) {
    return Effect.withFiber((fiber) => {
      const pending: PendingDispatch = {};
      let dispatched: DispatchEvent;
      let now: number;
      let budget: number | undefined;
      const inherited = fiber.getRef(CurrentLifecycleContext);
      const parent =
        inherited && "event" in inherited ? (inherited as EventContext<unknown>) : undefined;
      try {
        if (this.isClosed()) {
          throw new Error("EventBus is shut down");
        }
        if (!route) {
          throw new Error(`No handler registered for ${eventName(event)}`);
        }
        now = fiber.getRef(Clock.Clock).currentTimeMillisUnsafe();
        dispatched = DispatchEvent.create(
          invocationId(),
          route.name,
          options,
          parent?.event,
          now,
          fiber.getRef(ApplicationConfig).app?.name,
        );
        budget =
          options?.timeout === undefined
            ? undefined
            : toBudget(options.timeout, "Event dispatch timeout");
      } catch (error) {
        return Effect.fail(error);
      }
      this.#pending.add(pending);
      let execution = route.execute((store) => {
        const own = context(store);
        const child = parent ? inherit(own, parent) : own;
        if (parent) {
          Object.defineProperty(child, "parent", { value: parent, enumerable: true });
        }
        bindEvent(child, dispatched, options);
        if (params !== undefined) {
          Object.defineProperty(child, "params", { value: params, enumerable: true });
        }
        return child as C;
      });
      execution = this.#owned(route, execution);
      // The deadline wraps the lifecycle; a local budget only shortens an inherited one.
      if (budget !== undefined || route.timeout !== undefined) {
        execution = applyDeadline(
          execution,
          route.name,
          now,
          fiber.getRef(CurrentDeadline),
          budget,
          route.timeout,
        );
      }
      // A top-level dispatch is one DI operation; child dispatches share the caller's.
      if (parent === undefined && this.operations) {
        execution = this.operations.run(execution);
      }
      // Install cleanup before admission. The closed check and Set insertion
      // are synchronous; scope finalizers still run before drain can settle.
      const handled = Effect.onExitPrimitive(execution, (exit) => {
        pending.settle?.(
          Exit.isSuccess(exit)
            ? { status: "fulfilled", value: exit.value }
            : { status: "rejected", reason: Cause.squash(exit.cause) },
        );
        this.#pending.delete(pending);
        return undefined;
      });
      return observesDispatch(fiber.cache) ? this.#traceDispatch(handled) : handled;
    });
  }

  async drain(): Promise<void> {
    const results = await Promise.all(
      [...this.#pending].map((pending) => {
        pending.completion ??= new Promise((resolve) => {
          pending.settle = resolve;
        });
        return pending.completion;
      }),
    );
    const failures = results.filter((result) => result.status === "rejected");
    if (failures.length) {
      throw new AggregateError(
        failures.map((result) => result.reason),
        "Event dispatch failed during shutdown",
      );
    }
  }
}
