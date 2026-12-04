import type { EventBus } from "@efkit/events";
import { Effect } from "effect";
import type { GrpcDispatchContext } from "../types/dispatch.js";
import type { GrpcRequest } from "../types/grpc.js";
import type { GrpcRpc } from "../types/plan.js";

export function dispatchRpc(bus: EventBus, rpc: GrpcRpc) {
  const dispatch = bus.prepareContextDispatch<GrpcDispatchContext>(rpc.event, {
    source: "grpc",
    module: rpc.owner,
  });
  return (request: GrpcRequest, bytes: Uint8Array) =>
    dispatch((store) => ({
      input: request,
      request,
      bytes,
      decode: rpc.decode,
      store,
      result: undefined,
    })).pipe(
      Effect.catchCause((cause) =>
        bus.reportError(cause, { source: "grpc", module: rpc.owner, step: "grpc.request" }),
      ),
    );
}
