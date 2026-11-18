import { Cause, Effect, Schema } from "effect";
import { HttpServerResponse } from "effect/http";
import * as Socket from "effect/socket/Socket";
import type { HttpEndpoint } from "@effex/http";
import type { UseWSOptions, WsCodec, WsEventContext } from "../types/ws.js";

export function dispatchConnection(
  handlers: UseWSOptions["handlers"],
  codec: WsCodec,
  envelope?: Schema.Constraint,
): HttpEndpoint["dispatch"] {
  const decodeEnvelope = envelope ? Schema.decodeUnknownEffect(envelope) : undefined;
  return (request, bus, module) =>
    Effect.scoped(
      Effect.gen(function* () {
        const socket = yield* request.upgrade;
        const reader = yield* socket.reader;
        const writer = yield* socket.writer;
        return yield* Effect.gen(function* () {
          while (true) {
            const frames = yield* reader.pull;
            for (const rawMessage of frames) {
              // @effect-diagnostics-next-line unknownInEffectCatch:off
              const decoded = yield* Effect.try({
                try: () => codec.decode(rawMessage),
                catch: (error) => error,
              });
              const message = decodeEnvelope ? yield* decodeEnvelope(decoded) : decoded;
              const result = yield* bus.dispatchMessageContextEffect<WsEventContext>(
                message,
                handlers,
                (store) => ({
                  input: message,
                  request,
                  socket,
                  message,
                  rawMessage,
                  store,
                  result: undefined,
                }),
                { source: "ws", module },
              );
              if (result !== undefined) {
                // @effect-diagnostics-next-line unknownInEffectCatch:off
                const frame = yield* Effect.try({
                  try: () => codec.encode(result),
                  catch: (error) => error,
                });
                if (typeof frame !== "string" && !(frame instanceof Uint8Array)) {
                  return yield* Effect.fail(
                    // @effect-diagnostics-next-line globalErrorInEffectFailure:off
                    new TypeError("WebSocket codec must encode text or bytes"),
                  );
                }
                yield* writer.write(frame);
              }
            }
          }
        }).pipe(
          Effect.onError((cause) => {
            const error = Cause.squash(cause);
            if (
              Cause.hasInterruptsOnly(cause) ||
              (Socket.isSocketError(error) && error.reason._tag === "SocketCloseError")
            ) {
              return Effect.void;
            }
            return writer
              .write(new Socket.CloseEvent(1011))
              .pipe(
                Effect.catch((closeError) =>
                  Effect.logWarning("WebSocket error-close failed", closeError),
                ),
              );
          }),
        );
      }).pipe(
        Effect.catch((error) =>
          Socket.isSocketError(error) && error.reason._tag === "SocketCloseError"
            ? Effect.void
            : Effect.fail(error),
        ),
        Effect.as(HttpServerResponse.empty()),
      ),
    );
}
