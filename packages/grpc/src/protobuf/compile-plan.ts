import { Root, parse } from "protobufjs";
import { EventModule } from "@effex/events";
import { grpcDeclarations } from "../metadata/declarations.js";
import { emitProto } from "./emit-proto.js";
import type { ModuleClass, ModuleGraph } from "@effex/core/contracts";
import type { GrpcBinding, GrpcPlan, GrpcRpc } from "../types/plan.js";
import type { UseGrpcOptions } from "../types/grpc.js";
import type { HandlerClass } from "@effex/events";

function bindings(graph: ModuleGraph, grpcModule: ModuleClass) {
  const services = new Map<string, GrpcBinding[]>();
  const paths = new Set<string>();
  const owners = EventModule.getHandlerOwners(graph);
  for (const use of graph.uses) {
    if (use.module !== grpcModule) {
      continue;
    }
    const options = use.options as UseGrpcOptions | undefined;
    if (!Array.isArray(options?.handlers)) {
      throw new TypeError("gRPC handlers must be an array");
    }
    for (const handler of options.handlers as readonly HandlerClass[]) {
      const { metadata } = graph;
      const binding = metadata.get(grpcDeclarations.method, handler);
      const request = metadata.get(grpcDeclarations.payload, handler);
      const response = metadata.get(grpcDeclarations.response, handler);
      if (!binding || !request || !response || owners.get(handler) !== use.owner) {
        throw new Error(
          `${handler.name} must be a registered gRPC handler with @Unary, @Payload and @Response`,
        );
      }
      const { service, rpc } = binding.method;
      const path = `/${service}/${rpc}`;
      if (paths.has(path)) {
        throw new Error(`Multiple gRPC handlers for ${path}`);
      }
      paths.add(path);
      const rpcs = services.get(service) ?? [];
      services.set(service, rpcs);
      rpcs.push({ ...binding, owner: use.owner, request, response });
    }
  }
  return services;
}

export function compilePlan(graph: ModuleGraph, grpcModule: ModuleClass): GrpcPlan {
  const declarations = bindings(graph, grpcModule);
  const protoFiles = emitProto(declarations);
  const root = new Root();
  for (const file of protoFiles) {
    parse(file.content, root, { keepCase: true });
  }
  root.resolveAll();
  const services = new Map<string, readonly GrpcRpc[]>();
  for (const [service, rpcs] of declarations) {
    const rpcService = root.lookupService(service);
    services.set(
      service,
      rpcs.map((rpc) => {
        const method = rpcService.methods[rpc.method.rpc]!;
        const input = method.resolvedRequestType!;
        return {
          ...rpc,
          decode: (bytes) => input.toObject(input.decode(bytes), { defaults: true }),
          output: method.resolvedResponseType!,
        };
      }),
    );
  }
  return { protoFiles, services };
}
