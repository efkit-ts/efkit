import type { ModuleContext } from "@efkit/core";
import type { EventContext, HandlerClass } from "@efkit/events";
import type { Context } from "effect";
import { createApplication } from "@efkit/app";
import { DIContainer, Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { CurrentLifecycleContext } from "@efkit/core/runtime";
import { EventBus, EventModule, MessageLifecycle, On } from "@efkit/events";
import { Effect, Logger } from "effect";
import assert from "node:assert/strict";
import type { Application, Cell, DiWork } from "./workload.js";
import { runEfkit } from "./run-efkit.js";
import { workload } from "./workload.js";

/**
 * DI-only Efkit fixture: resolution is driven by a minimal
 * compiled lifecycle — a message dispatch through the real EventBus surface —
 * because the container has no bare scoped-resolve API outside a lifecycle.
 * The handler resolves the registered singletons through its factory-injected
 * owner-scoped `DIContainer` view; Efkit registers no request-scoped
 * providers, so the M scoped tokens of the cell resolve on the Nest side only
 * (recorded as a plan finding, not worked around here).
 */
export async function startEfkitDI(cell: Cell, work: DiWork): Promise<Application> {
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
        assert.equal(active, context, "Efkit handler has no active operation scope");
        const id = context.metadata.invocationId;
        yield* Effect.addFinalizer(() => Effect.sync(() => audit.release(id)));
        yield* Effect.promise(() => audit.arrive(id, context.store));
        assert.equal(
          yield* CurrentLifecycleContext,
          active,
          "Efkit lost operation context after await",
        );
        return yield* resolving;
      });
    }
  }
  const ready = Promise.withResolvers<{ bus: EventBus; context: Context.Context<never> }>();
  let bus: EventBus;
  @Module()
  class Root {
    onStartupReady(module: ModuleContext) {
      bus = module.get(EventBus);
    }

    onApplicationExecute() {
      return Effect.gen(function* () {
        const context = yield* Effect.context<never>();
        ready.resolve({ bus, context });
        return yield* Effect.never;
      });
    }
  }
  UseLayer({
    token: Resolve,
    *use() {
      return new Resolve(yield* serviceKey(DIContainer));
    },
  })(Root);
  UseModule(
    EventModule.configure({
      handlers: [Resolve] satisfies readonly HandlerClass[],
      lifecycle: MessageLifecycle,
    }),
  )(Root);
  for (const { token, value } of providers) {
    UseLayer(token, value)(Root);
  }

  const { value, close } = await runEfkit(
    createApplication(Root).pipe(Effect.provide(Logger.layer([]))),
    ready.promise,
  );
  try {
    const { bus, context } = value;
    const dispatch = bus.prepareMessageDispatch([Resolve], {
      source: "events",
      module: Root,
    });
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
