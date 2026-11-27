import type { Token } from "@effex/core/contracts";
import type { RpcServerDefinition } from "@effex/rpc";
import type { ServerCredentials } from "@grpc/grpc-js";
import { Server } from "@grpc/grpc-js";
import { Context, Effect } from "effect";
import { GrpcModule } from "../grpc.module.js";
import { bindGrpcLifecycle } from "../middleware/bind-lifecycle.js";
import { compilePlan } from "../protobuf/compile-plan.js";
import { GrpcServer } from "./grpc-server.js";
import { serve } from "./serve.js";

export interface GrpcDefinitionOptions {
  readonly connection?: Server | Token<Server>;
  readonly address: string;
  readonly credentials: ServerCredentials;
}

export function grpcServer(options?: GrpcDefinitionOptions): RpcServerDefinition {
  const connection = options?.connection;
  const token =
    typeof connection === "symbol" || typeof connection === "function" || Context.isKey(connection);
  if (connection !== undefined && !token && !(connection instanceof Server)) {
    throw new TypeError("grpcServer connection must be a gRPC Server instance or injection token");
  }
  return {
    decorate: ({ lifecycle, handlers }) => bindGrpcLifecycle(lifecycle, handlers),
    compile: (graph, registration) => {
      const aggregate = registration.owner === GrpcModule && options === undefined;
      const plan = compilePlan(
        aggregate
          ? graph
          : {
              ...graph,
              uses: [
                ...graph.uses.filter((use) => use.module !== GrpcModule),
                {
                  module: GrpcModule,
                  owner: registration.owner,
                  options: { handlers: registration.handlers },
                },
              ],
            },
        GrpcModule,
      );
      return {
        schema: {
          protocol: "grpc",
          namespace: registration.namespace,
          protoFiles: plan.protoFiles,
        },
        inject: token ? [connection] : [],
        start: (bus, injected: Server) => {
          if (aggregate && plan.services.size === 0) {
            return Effect.succeed(Effect.never);
          }
          if (options === undefined) {
            return Effect.flatMap(GrpcServer, (settings) =>
              serve(bus, plan).pipe(Effect.provideService(GrpcServer, settings)),
            );
          }
          const native = token ? injected : (connection as Server | undefined);
          if (native !== undefined && !(native instanceof Server)) {
            return Effect.die(new TypeError("grpcServer connection must resolve to a gRPC Server"));
          }
          return serve(bus, plan, native).pipe(Effect.provideService(GrpcServer, options));
        },
      };
    },
  };
}
