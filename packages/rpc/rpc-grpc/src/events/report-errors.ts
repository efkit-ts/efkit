import type { EventBus } from "@efkit/events";
import { Cause, Effect } from "effect";
import type { GrpcRpc } from "../types/plan.js";

export function reportErrors(bus: EventBus, rpc: GrpcRpc) {
  return Effect.catchCause((cause: Cause.Cause<unknown>) =>
    bus.reportError(cause, { source: "grpc", module: rpc.owner, step: "grpc.request" }),
  );
}
