import type { ModuleClass, Token } from "@efkit/core/contracts";
import type { AdapterDefinition } from "@efkit/core/extension";
import type { MiddlewareEntry } from "@efkit/events";
import { UseLayer, UseModule, serviceKey } from "@efkit/core";
import { applyDecorators } from "@efkit/core/extension";
import { EventBus, EventModule, UseMiddleware } from "@efkit/events";
import { Context } from "effect";
import type { ClientIntercept } from "../types/call.js";
import type { UseClientAdapterOptions, UseClientOptions } from "../types/client.js";
import { ClientCallHandler } from "../events/client-call-handler.js";
import { ClientLifecycle } from "../events/client-lifecycle.js";
import { clientCall } from "../services/client-call.js";

function isDefinition<A>(
  adapter: Token<A> | AdapterDefinition<A>,
): adapter is AdapterDefinition<A> {
  return typeof adapter === "object" && adapter !== null && "provider" in adapter;
}

/** A call handler of its own, so two registrations never share middleware. */
function callHandler(middleware: readonly MiddlewareEntry[]) {
  class Call extends ClientCallHandler {}
  for (const entry of middleware) {
    if (typeof entry === "function") {
      UseMiddleware(entry as never)(Call);
    } else {
      const { middleware: item, parameters, ...options } = entry;
      UseMiddleware(item as never, parameters as never, options)(Call);
    }
  }
  return Call;
}

function useCall(handler: typeof ClientCallHandler) {
  return UseModule(
    EventModule.configure(() => ({ handlers: [handler], lifecycle: ClientLifecycle })),
    { shared: true },
  );
}

export function UseClient<I, T>(
  options: Omit<UseClientOptions<T>, "token"> & { readonly token: Context.Key<I, T> },
): (target: ModuleClass) => void;
export function UseClient<T>(options: UseClientOptions<T>): (target: ModuleClass) => void;
export function UseClient<T>(options: UseClientAdapterOptions<T>): (target: ModuleClass) => void;
export function UseClient<T>(
  options: UseClientOptions<T> | UseClientAdapterOptions<T>,
): (target: ModuleClass) => void {
  if (
    !options ||
    (typeof options.token !== "symbol" &&
      typeof options.token !== "function" &&
      !Context.isKey(options.token))
  ) {
    throw new TypeError("UseClient requires an explicit class, symbol or Effect service token");
  }
  if ("adapter" in options ? !options.adapter : typeof options.client?.acquire !== "function") {
    throw new TypeError(
      "adapter" in options
        ? "UseClient requires an adapter"
        : "UseClient requires a client definition",
    );
  }
  const { token, middleware } = options;
  const handler = middleware === undefined ? undefined : callHandler(middleware);
  return (target: ModuleClass): void => {
    const call = (bus: EventBus) => clientCall(bus, handler!, target);
    if ("adapter" in options) {
      const { adapter } = options;
      const definition = isDefinition(adapter) ? adapter : undefined;
      const selected = isDefinition(adapter) ? adapter.token : adapter;
      applyDecorators(
        ...(definition ? [UseLayer(definition.provider)] : []),
        ...(handler ? [useCall(handler)] : []),
        UseLayer({
          token,
          *use() {
            const resolved = yield* serviceKey(selected);
            const bus = handler ? yield* serviceKey(EventBus) : undefined;
            if (resolved?.client === undefined) {
              throw new TypeError(
                "UseClient adapter has no client; an adapter that only consumes cannot be used as one",
              );
            }
            if (!handler) {
              return resolved.client;
            }
            if (!resolved.intercept) {
              throw new TypeError("UseClient middleware requires an adapter that can intercept");
            }
            return resolved.intercept(call(bus!));
          },
        }),
      )(target);
      return;
    }
    const { client } = options;
    if (handler && !client.intercept) {
      throw new TypeError("UseClient middleware requires a client that can intercept");
    }
    const inject = client.inject ?? [];
    applyDecorators(
      ...(handler ? [useCall(handler)] : []),
      UseLayer({
        token,
        *use() {
          const bus = handler ? yield* serviceKey(EventBus) : undefined;
          const dependencies: unknown[] = [];
          for (const dependency of inject) {
            dependencies.push(yield* serviceKey(dependency));
          }
          const acquired = yield* client.acquire(...(dependencies as never[]));
          return handler
            ? (client.intercept as (client: T, call: ClientIntercept) => T)(acquired, call(bus!))
            : acquired;
        },
      }),
    )(target);
  };
}
