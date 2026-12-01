import type { EventContext, HandlerClass } from "@effex/events";
import { createModuleApplication } from "@effex/app";
import { DIContainer, Module, UseLayer, UseModule } from "@effex/core";
import { defineInjection } from "@effex/core/extension";
import { CurrentLifecycleContext } from "@effex/core/runtime";
import { EventBus, EventModule, MessageLifecycle, On } from "@effex/events";
import { Effect, Exit, Layer, Logger, Scope } from "effect";
import assert from "node:assert/strict";
import type { Application, Cell, DiWork } from "./workload.js";
import { workload } from "./workload.js";

/**
 * DI-only Effex fixture: resolution is driven by a minimal
 * compiled lifecycle — a message dispatch through the real EventBus surface —
 * because the container has no bare scoped-resolve API outside a lifecycle.
 * The handler resolves the registered singletons through its constructor-
 * injected owner-scoped `DIContainer` view; Effex registers no request-scoped
 * providers, so the M scoped tokens of the cell resolve on the Nest side only
 * (recorded as a plan finding, not worked around here).
 */
export async function startEffexDI(cell: Cell, work: DiWork): Promise<Application> {
  const providers = work.providers;
  @On(workload.event)
  class Resolve {
    constructor(private readonly container: DIContainer) {}

    handle(context: EventContext<unknown>) {
      const audit = work.contextAudit;
      const resolving = Effect.forEach(
        providers,
        (provider) =>
          this.container.resolve(provider.token).pipe(
            Effect.map((service) => {
              work.check(service, provider.value);
              return service;
            }),
          ),
        { discard: true },
      );
      if (work.verifying) {
        work.count();
      }
      if (!audit.active) {
        return resolving;
      }
      return Effect.gen(function* () {
        const active = yield* CurrentLifecycleContext;
        assert.equal(active, context, "Effex handler has no active operation scope");
        const id = context.metadata.invocationId;
        yield* Effect.addFinalizer(() => Effect.sync(() => audit.release(id)));
        yield* Effect.promise(() => audit.arrive(id, context.store));
        assert.equal(
          yield* CurrentLifecycleContext,
          active,
          "Effex lost operation context after await",
        );
        return yield* resolving;
      });
    }
  }
  // The tooling profile does not lower constructor metadata, so the handler's
  // constructor injection is declared explicitly, exactly like chain handlers.
  defineInjection(
    () => [DIContainer],
    ([container]) => new Resolve(container as DIContainer),
  )(Resolve);
  @Module()
  class Root {}
  UseModule(
    EventModule.configure(() => ({
      handlers: [Resolve] satisfies readonly HandlerClass[],
      lifecycle: MessageLifecycle,
    })),
  )(Root);
  for (const { token, value } of providers) {
    UseLayer(token, value)(Root);
  }

  const scope = Scope.makeUnsafe();
  const close = () => Effect.runPromise(Scope.close(scope, Exit.void));
  try {
    const app = await Effect.runPromise(
      Effect.gen(function* () {
        const services = yield* Layer.build(Logger.layer([]));
        return yield* createModuleApplication(Root).pipe(Effect.provideContext(services));
      }).pipe(Scope.provide(scope)),
    );
    const bus = app.get(EventBus);
    const dispatch = bus.prepareMessageDispatch([Resolve], {
      source: "events",
      module: Root,
    });
    // The application context is snapshotted once: app.provide rebuilds it
    // per call (O(services)), which would dominate the per-op cost.
    const context = Effect.runSync(app.provide(Effect.context<never>()));
    return {
      close,
      deliver: (record) =>
        Effect.runPromise(
          Effect.provideContext(
            dispatch(workload.decode(record.value).event, (store) => ({
              input: record,
              message: record,
              payload: record,
              store,
              result: undefined,
            })),
            context,
          ),
        ).then(() => undefined),
    };
  } catch (error) {
    await close();
    throw error;
  }
}
