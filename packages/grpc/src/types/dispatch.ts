import type { GrpcRequestContext } from "./grpc.js";
import type { GrpcRpc } from "./plan.js";

export interface GrpcDispatchContext extends GrpcRequestContext {
  readonly bytes: Uint8Array;
  readonly decode: GrpcRpc["decode"];
}
