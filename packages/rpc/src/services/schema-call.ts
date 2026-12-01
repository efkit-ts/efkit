import type { ModuleClass } from "@effex/core/contracts";
import type { EventBus, EventContext, EventKey } from "@effex/events";
import type { Schema } from "effect";
import { Effect } from "effect";
import { Schema as S } from "effect";

/**
 * One RPC method whose input and output are Effect schemas (tRPC, SOAP): decodes the raw input,
 * dispatches the handler through the RPC lifecycle, encodes the result, and reports any failure to
 * the owner's error handlers.
 */
export function schemaCall(
  bus: EventBus,
  ready: Effect.Effect<void, unknown>,
  method: {
    readonly source: string;
    readonly owner: ModuleClass;
    readonly event: EventKey;
    readonly input: Schema.Constraint;
    readonly output: Schema.Constraint;
  },
) {
  const dispatch = bus.prepareContextDispatch<EventContext<unknown>>(method.event, {
    source: method.source,
    module: method.owner,
  });
  const decode = S.decodeUnknownEffect(method.input) as (
    input: unknown,
  ) => Effect.Effect<unknown, unknown>;
  const encode = S.encodeUnknownEffect(method.output) as (
    output: unknown,
  ) => Effect.Effect<unknown, unknown>;
  return (input: unknown) =>
    Effect.andThen(
      ready,
      Effect.flatMap(decode(input), (payload) =>
        dispatch((store) => ({ input, payload, store, result: undefined })),
      ),
    ).pipe(
      Effect.flatMap(encode),
      Effect.catchCause((cause) =>
        bus.reportError(cause, {
          source: method.source,
          module: method.owner,
          step: "rpc.request",
        }),
      ),
    );
}
