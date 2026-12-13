import type { MetadataReader, ModuleClass } from "@efkit/core/contracts";
import type { HandlerClass } from "@efkit/events";
import type { RpcRegistration } from "@efkit/rpc";
import { documentation } from "@efkit/core";
import { EventModule, eventName } from "@efkit/events";
import { Predicate, Result } from "effect";
import { ProtobufDescriptor, ProtobufMessage } from "effect/protobuf";
import type { GrpcMessage } from "../types/message.js";
import type { GrpcBinding, GrpcPlan, GrpcRpc } from "../types/plan.js";
import { grpcDeclarations } from "../metadata/declarations.js";
import { defineMessage } from "./define-message.js";
import { emitProto } from "./emit-proto.js";
import { isProtoIdentifier } from "./identifier.js";

/** The message a handler declared, validated; undefined when it declared none. */
function messageOf(model: unknown): GrpcMessage | undefined {
  if (typeof model !== "object" || model === null) {
    return undefined;
  }
  const { name, fields } = model as Partial<GrpcMessage>;
  return typeof name === "string" && typeof fields === "object" && fields !== null
    ? defineMessage(model as GrpcMessage)
    : undefined;
}

/** The RPC comment: the operation's summary, then its description. */
function operationDoc(
  operation: ({ readonly summary?: string } & Record<string, unknown>) | undefined,
) {
  if (operation === undefined) {
    return undefined;
  }
  const parts = [operation.summary, operation.description].filter(Predicate.isString);
  return parts.length > 0 ? parts.join("\n\n") : undefined;
}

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
  // `@efkit/schema/grpc` declares the validated message once; the plan reads it back.
  const request = messageOf(metadata.get(documentation.payload, handler));
  const response = messageOf(metadata.get(documentation.responses, handler)?.[0]?.model);
  if (declared === undefined || separator === -1 || rpcSeparator === -1 || !request || !response) {
    throw new Error(
      `${handler.name} must be a registered gRPC handler with @Unary or @Stream, @Payload and @Response`,
    );
  }
  const pkg = identity!.slice(0, separator);
  const svc = event!.slice(0, rpcSeparator);
  const rpc = event!.slice(rpcSeparator + 1);
  if (
    !isProtoIdentifier(rpc) ||
    !(pkg === "" || pkg.split(".").every(isProtoIdentifier)) ||
    !svc.split(".").every(isProtoIdentifier)
  ) {
    throw new Error(`Invalid gRPC method ${pkg}:${svc}.${rpc}`);
  }
  const doc = operationDoc(metadata.get(documentation.operation, handler));
  return {
    method: {
      service: pkg === "" ? svc : `${pkg}.${svc}`,
      rpc,
      ...(metadata.get(grpcDeclarations.stream, handler) === true && { stream: true }),
    },
    ...(doc !== undefined && { doc }),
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
  const files = emitProto(declarations);
  const descriptors = ProtobufDescriptor.make(files.map((file) => file.descriptor));
  if (Result.isFailure(descriptors)) {
    throw new Error(`Invalid gRPC protobuf descriptors: ${descriptors.failure.message}`);
  }
  const services = new Map<string, readonly GrpcRpc[]>();
  for (const [service, rpcs] of declarations) {
    const methods = new Map(
      descriptors.success
        .getService(service)!
        .methods.map((method) => [method.name, method] as const),
    );
    services.set(
      service,
      rpcs.map((rpc) => {
        const method = methods.get(rpc.method.rpc)!;
        const decode = ProtobufMessage.decode(method.input, { readUnknownFields: false });
        const stream = method.clientStreaming;
        return {
          ...rpc,
          stream,
          decode: (bytes) => Result.getOrThrow(decode(bytes)),
          output: method.output,
        };
      }),
    );
  }
  return {
    protoFiles: files.map(({ name, content }) => Object.freeze({ name, content })),
    services,
  };
}
