import type { ModuleClass, ModuleGraph, Token } from "@effex/core/contracts";
import type { ErrorHandlerOptions, EventBus, HandlerClass } from "@effex/events";
import type { EventLifecycle } from "@effex/events";
import type { Effect } from "effect";

export interface RpcServerPlan {
  readonly schema: Readonly<Record<string, unknown>>;
  readonly inject?: readonly Token[];
  readonly start: (
    bus: EventBus,
    ...dependencies: never[]
  ) => Effect.Effect<Effect.Effect<void, unknown>, unknown, unknown>;
}

export interface RpcServerDefinition {
  readonly decorate?: (
    registration: Pick<RpcRegistration, "handlers" | "lifecycle">,
  ) => (target: ModuleClass) => void;
  readonly compile: (graph: ModuleGraph, registration: RpcRegistration) => RpcServerPlan;
}

export interface UseRpcOptions extends ErrorHandlerOptions {
  readonly namespace: string;
  readonly server: RpcServerDefinition;
  readonly handlers: readonly HandlerClass[];
  readonly lifecycle?: EventLifecycle;
}

export interface RpcRegistration extends UseRpcOptions {
  readonly owner: ModuleClass;
  readonly lifecycle: EventLifecycle;
}
