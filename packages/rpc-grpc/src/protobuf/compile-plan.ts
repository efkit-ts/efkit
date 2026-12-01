import type { MetadataReader, ModuleClass } from "@effex/core/contracts";
import type { HandlerClass } from "@effex/events";
import type { RpcRegistration } from "@effex/rpc";
import { EventModule, eventName } from "@effex/events";
import { Root, parse } from "protobufjs";
import type { GrpcBinding, GrpcPlan, GrpcRpc } from "../types/plan.js";
import { grpcDeclarations } from "../metadata/declarations.js";
import { emitProto } from "./emit-proto.js";

function compileHandler(
  metadata: MetadataReader,
  handler: HandlerClass,
  owner: ModuleClass,
): GrpcBinding {
  const declared = EventModule.getEvent(handler, metadata);
  const identity = declared === undefined ? undefined : eventName(declared);
  const separator = identity === undefined ? -1 : identity.indexOf(":");
  const event =
    identity === undefined || separator === -1 ? undefined : identity.slice(separator + 1);
  const rpcSeparator = event === undefined ? -1 : event.lastIndexOf(".");
  const request = metadata.get(grpcDeclarations.payload, handler);
  const response = metadata.get(grpcDeclarations.response, handler);
  if (declared === undefined || separator === -1 || rpcSeparator === -1 || !request || !response) {
    throw new Error(
      `${handler.name} must be a registered gRPC handler with @Unary, @Payload and @Response`,
    );
  }
  const pkg = identity!.slice(0, separator);
  const svc = event!.slice(0, rpcSeparator);
  const rpc = event!.slice(rpcSeparator + 1);
  const doc = metadata.get(grpcDeclarations.doc, handler);
  return {
    method: { service: pkg === "" ? svc : `${pkg}.${svc}`, rpc, ...(doc !== undefined && { doc }) },
    event: declared as symbol,
    owner,
    request,
    response,
  };
}

function bindings(registrations: readonly RpcRegistration[], metadata: MetadataReader) {
  const services = new Map<string, GrpcBinding[]>();
  const paths = new Set<string>();
  for (const { owner, handlers } of registrations) {
    for (const handler of handlers) {
      const binding = compileHandler(metadata, handler, owner);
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

export function compilePlan(
  registrations: readonly RpcRegistration[],
  metadata: MetadataReader,
): GrpcPlan {
  const declarations = bindings(registrations, metadata);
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
