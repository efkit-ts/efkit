import type { ModuleClass } from "@efkit/core/contracts";
import type { ProtobufDescriptor } from "effect/protobuf";
import type { GrpcMethod, GrpcProtoFile } from "./grpc.js";
import type { GrpcMessage } from "./message.js";

export interface GrpcBinding {
  readonly method: GrpcMethod;
  /** The `@Operation` summary and description, emitted as the RPC comment. */
  readonly doc?: string;
  readonly event: symbol;
  readonly owner: ModuleClass;
  readonly request: GrpcMessage;
  readonly response: GrpcMessage;
}

export interface GrpcRpc extends GrpcBinding {
  /** True for a client-streaming request: several messages, one response. */
  readonly stream: boolean;
  readonly decode: (bytes: Uint8Array) => Readonly<Record<string, unknown>>;
  readonly output: ProtobufDescriptor.MessageDescriptor;
}

export interface GrpcPlan {
  readonly protoFiles: readonly GrpcProtoFile[];
  readonly services: ReadonlyMap<string, readonly GrpcRpc[]>;
}
