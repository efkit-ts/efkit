import type { Stream } from "effect";
import type { GrpcRequestContext } from "./grpc.js";
import type { GrpcRpc } from "./plan.js";

export interface GrpcDispatchContext extends GrpcRequestContext {
  readonly bytes: Uint8Array;
  readonly decode: GrpcRpc["decode"];
}

/** A client-streaming dispatch: `messages` is the undecoded request stream, read on demand. */
export interface GrpcStreamDispatchContext extends GrpcRequestContext {
  readonly messages: Stream.Stream<Uint8Array, unknown>;
  readonly decode: GrpcRpc["decode"];
}
