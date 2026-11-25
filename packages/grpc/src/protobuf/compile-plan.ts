import type { ModuleClass, ModuleGraph } from "@effex/core/contracts";
import type { HandlerClass } from "@effex/events";
import { EventModule, eventName } from "@effex/events";
import { Root, parse } from "protobufjs";
import type { UseGrpcOptions } from "../types/grpc.js";
import type { GrpcBinding, GrpcPlan, GrpcRpc } from "../types/plan.js";
import { grpcDeclarations } from "../metadata/declarations.js";
import { emitProto } from "./emit-proto.js";

function compileHandler(
  graph: ModuleGraph,
  handler: HandlerClass,
  owner: ModuleClass,
  owners: ReadonlyMap<HandlerClass, ModuleClass>,
): GrpcBinding {
  const { metadata } = graph;
  const declared = EventModule.getEvent(handler, metadata);
  const identity = declared === undefined ? undefined : eventName(declared);
  const separator = identity === undefined ? -1 : identity.indexOf(":");
  const event =
    identity === undefined || separator === -1 ? undefined : identity.slice(separator + 1);
  const rpcSeparator = event === undefined ? -1 : event.lastIndexOf(".");
  if (declared === undefined || separator === -1 || rpcSeparator === -1) {
    throw new Error(
      `${handler.name} must be a registered gRPC handler with @Unary, @Payload and @Response`,
    );
  }
  const pkg = identity!.slice(0, separator);
  const svc = event!.slice(0, rpcSeparator);
  const rpc = event!.slice(rpcSeparator + 1);
  const service = pkg === "" ? svc : `${pkg}.${svc}`;
  const doc = metadata.get(grpcDeclarations.doc, handler);
  const request = metadata.get(grpcDeclarations.payload, handler);
  const response = metadata.get(grpcDeclarations.response, handler);
  if (!request || !response || owners.get(handler) !== owner) {
    throw new Error(
      `${handler.name} must be a registered gRPC handler with @Unary, @Payload and @Response`,
    );
  }
  return {
    method: { service, rpc, ...(doc !== undefined && { doc }) },
    event: declared as symbol,
    owner,
    request,
    response,
  };
}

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
      const binding = compileHandler(graph, handler, use.owner, owners);
      const path = `/${binding.method.service}/${binding.method.rpc}`;
      if (paths.has(path)) {
        throw new Error(`Multiple gRPC handlers for ${path}`);
      }
      paths.add(path);
      const rpcs = services.get(binding.method.service) ?? [];
      services.set(binding.method.service, rpcs);
      rpcs.push(binding);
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
