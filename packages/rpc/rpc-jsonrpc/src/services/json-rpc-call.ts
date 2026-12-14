import type { ModuleClass } from "@efkit/core/contracts";
import type { EventBus, EventContext, EventKey, Route } from "@efkit/events";
import type { Schema as SchemaType } from "effect";
import { Effect, Schema } from "effect";
import { InvalidJsonRpcParams } from "../errors/invalid-params.js";

export function jsonRpcCall(
  bus: EventBus,
  ready: Effect.Effect<void, unknown>,
  method: {
    readonly owner: ModuleClass;
    readonly event: EventKey;
    readonly payload: SchemaType.Constraint;
    readonly response: SchemaType.Constraint;
  },
) {
  const envelope: Pick<Route<EventContext<unknown>>, "before" | "after"> = {
    before: [
      {
        name: "guard",
        hooks: [
          (context) =>
            Schema.decodeUnknownEffect(method.payload)(context.input).pipe(
              Effect.map((payload) => {
                context.payload = payload;
              }),
              Effect.mapError((cause) => new InvalidJsonRpcParams({ cause })),
            ),
        ],
      },
    ],
    after: [
      {
        name: "result",
        hooks: [
          (context) =>
            Effect.map(Schema.encodeUnknownEffect(method.response)(context.result), (result) => {
              context.result = result;
            }),
        ],
      },
    ],
  };
  const dispatch = bus.prepareContextDispatch<EventContext<unknown>>(
    method.event,
    { source: "jsonrpc", module: method.owner },
    "owned",
    envelope,
  );
  return (params: unknown) =>
    Effect.andThen(
      ready,
      dispatch((store) => ({ input: params, payload: params, store, result: undefined })),
    ).pipe(
      Effect.catchCause((cause) =>
        bus.reportError(cause, {
          source: "jsonrpc",
          module: method.owner,
          step: "rpc.request",
        }),
      ),
    );
}
