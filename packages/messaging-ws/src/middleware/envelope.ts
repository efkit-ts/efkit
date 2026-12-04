import type { Schema } from "effect";
import { createToken } from "@efkit/core/contracts";
import { EventPriority, MessageLifecycle, Middleware, OnStage } from "@efkit/events";
import { Effect } from "effect";
import type { WsEventContext } from "../types/ws.js";

@Middleware()
export class WsEnvelope {
  static readonly decoder =
    createToken<ReturnType<typeof Schema.decodeUnknownEffect<Schema.Constraint>>>(
      "ws:decode-envelope",
    );

  @OnStage(MessageLifecycle, "validate", { priority: EventPriority.FIRST })
  validate(context: WsEventContext) {
    if (!context.store.has(WsEnvelope.decoder)) {
      return;
    }
    return Effect.map(context.store.get(WsEnvelope.decoder)(context.input), (message) => {
      Object.assign(context, { input: message, message });
    });
  }
}
