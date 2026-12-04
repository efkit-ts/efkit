import type { MetadataReader, ModuleClass } from "@efkit/core/contracts";
import type { Adapter, AdapterDefinition } from "@efkit/core/extension";
import type { ErrorHandlerOptions, EventBus, HandlerClass, MiddlewareEntry } from "@efkit/events";
import type { Effect, Scope } from "effect";

/** The handlers one module registered, with the module that owns them. */
export interface RpcRegistration {
  readonly owner: ModuleClass;
  readonly handlers: readonly HandlerClass[];
}

/** What an adapter needs to serve. Handlers are dispatched through `bus`; `ready` gates the first call. */
export interface RpcServeContext {
  readonly bus: EventBus;
  /** Reads the handlers' declarations (`@Unary`, `@TrpcProcedure`, ...). */
  readonly metadata: MetadataReader;
  /** Every module that selected this adapter, so one adapter can serve them on one listener. */
  readonly registrations: readonly RpcRegistration[];
  readonly ready: Effect.Effect<void, unknown>;
}

/** A protocol's server: it opens a listener, routes calls to handlers, and closes with its scope. */
export interface RpcAdapter {
  /** Returns the effect that runs until the listener fails. */
  serve(
    context: RpcServeContext,
  ): Effect.Effect<Effect.Effect<void, unknown>, unknown, Scope.Scope>;
}

/** A document derived from declarations alone: `{ protocol, ... }`, such as protobuf files. */
export type RpcSchema = Readonly<Record<string, unknown>> & { readonly protocol: string };

/** An adapter and how it is provided: what `grpcServer()` and `trpcServer()` return. */
export interface RpcAdapterDefinition<
  A extends RpcAdapter = RpcAdapter,
> extends AdapterDefinition<A> {
  readonly protocol: string;
  readonly settings?: Readonly<Record<string, unknown>>;
  /** Registers a transport served by another capability on the declaring module. */
  readonly mount?: () => (target: ModuleClass) => void;
}

export interface RpcModuleOptions extends Adapter<RpcAdapter>, ErrorHandlerOptions {
  readonly handlers: readonly HandlerClass[];
}

/** `UseRpc` options: an adapter token the module provides, or the definition a protocol returns. */
export type UseRpcOptions = Omit<RpcModuleOptions, "adapter"> & {
  readonly adapter: RpcModuleOptions["adapter"] | RpcAdapterDefinition;
  /** Hooks to `RpcLifecycle` stages for these handlers. */
  readonly middleware?: readonly MiddlewareEntry[];
};
