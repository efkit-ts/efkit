import type { ModuleClass } from "@efkit/core/contracts";
import type { EventBus, EventContext, EventKey, Route } from "@efkit/events";
import type { Schema as SchemaType } from "effect";
import { Effect, Schema } from "effect";

export function trpcCall(
  bus: EventBus,
  ready: Effect.Effect<void, unknown>,
  method: {
    readonly owner: ModuleClass;
    readonly event: EventKey;
    readonly input: SchemaType.Constraint;
    readonly output: SchemaType.Constraint;
  },
) {
  const envelope: Pick<Route<EventContext<unknown>>, "before" | "after"> = {
    before: [
      {
        name: "guard",
        hooks: [
          (context) =>
            Effect.map(Schema.decodeUnknownEffect(method.input)(context.input), (payload) => {
              context.payload = payload;
            }),
        ],
      },
    ],
    after: [
      {
        name: "result",
        hooks: [
          (context) =>
            Effect.map(Schema.encodeUnknownEffect(method.output)(context.result), (result) => {
              context.result = result;
            }),
        ],
      },
    ],
  };
  const dispatch = bus.prepareContextDispatch<EventContext<unknown>>(
    method.event,
    { source: "trpc", module: method.owner },
    "owned",
    envelope,
  );
  return (input: unknown) =>
    Effect.andThen(
      ready,
      dispatch((store) => ({ input, payload: input, store, result: undefined })),
    ).pipe(
      Effect.catchCause((cause) =>
        bus.reportError(cause, {
          source: "trpc",
          module: method.owner,
          step: "rpc.request",
        }),
      ),
    );
}
