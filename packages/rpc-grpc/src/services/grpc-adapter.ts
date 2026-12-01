import type { RpcAdapter, RpcServeContext } from "@effex/rpc";
import type { Server, ServerCredentials } from "@grpc/grpc-js";
import { Effect } from "effect";
import { compilePlan } from "../protobuf/compile-plan.js";
import { serve } from "./serve.js";

export interface GrpcAdapterOptions {
  readonly address: string;
  readonly credentials: ServerCredentials;
}

/**
 * Serves unary gRPC methods. Every registration that selects it shares one listener; without a
 * `server` it creates its own, and with one the caller's server is used (and shut down with the scope).
 */
export class GrpcAdapter implements RpcAdapter {
  constructor(
    private readonly options: GrpcAdapterOptions,
    private readonly server?: Server,
  ) {}

  serve({ bus, metadata, registrations, ready }: RpcServeContext) {
    const plan = compilePlan(registrations, metadata);
    return plan.services.size === 0
      ? Effect.succeed(Effect.never)
      : serve(bus, ready, plan, this.options, this.server);
  }
}
