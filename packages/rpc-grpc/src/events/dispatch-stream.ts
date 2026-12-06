import type { EventBus } from "@efkit/events";
import { Stream } from "effect";
import type { GrpcStreamDispatchContext } from "../types/dispatch.js";
import type { GrpcRequest } from "../types/grpc.js";
import type { GrpcRpc } from "../types/plan.js";
import { reportErrors } from "./report-errors.js";

export function dispatchStream(bus: EventBus, rpc: GrpcRpc) {
  const dispatch = bus.prepareContextDispatch<GrpcStreamDispatchContext>(rpc.event, {
    source: "grpc",
    module: rpc.owner,
  });
  return (request: GrpcRequest, messages: Stream.Stream<Uint8Array, unknown>) =>
    dispatch((store) => ({
      input: request,
      request,
      messages,
      decode: rpc.decode,
      store,
      result: undefined,
    })).pipe(reportErrors(bus, rpc));
}
