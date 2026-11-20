import { Effect } from "effect";
import { EventTiming } from "@effex/core/runtime";
import type { EventBus } from "@effex/events";
import type { GrpcRpc } from "../types/plan.js";
import type { GrpcRequest } from "../types/grpc.js";
import type { GrpcDispatchContext } from "../types/dispatch.js";

export function dispatchRpc(bus: EventBus, rpc: GrpcRpc) {
  const dispatch = bus.prepareContextDispatch<GrpcDispatchContext>(rpc.event, {
    source: "grpc",
    module: rpc.owner,
  });
  return (request: GrpcRequest, bytes: Uint8Array) =>
    EventTiming.ensure("grpc", "request", () => {
      const execution = dispatch((store) => ({
        input: request,
        request,
        bytes,
        decode: rpc.decode,
        store,
        result: undefined,
      }));
      return execution.pipe(
        Effect.catchCause((cause) =>
          bus.reportError(cause, { source: "grpc", module: rpc.owner, step: "grpc.request" }),
        ),
      );
    });
}
