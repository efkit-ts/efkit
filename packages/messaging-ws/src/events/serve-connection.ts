import type { ModuleClass } from "@effex/core/contracts";
import type { EventBus, HandlerClass } from "@effex/events";
import type { HttpServerRequest } from "effect/http";
import { CurrentLifecycleContext } from "@effex/core/runtime";
import { Cause, Effect, Schema, Scope } from "effect";
import * as Socket from "effect/socket/Socket";
import type { WsCodec, WsFrame } from "../types/ws.js";
import { prepareFrameDispatch } from "./prepare-frame-dispatch.js";

function isClose(cause: Cause.Cause<unknown>, normalOnly: boolean): boolean {
  return (
    cause.reasons.length > 0 &&
    cause.reasons.every((reason) => {
      if (!Cause.isFailReason(reason) || !Socket.isSocketError(reason.error)) {
        return false;
      }
      const close = reason.error.reason;
      return (
        close._tag === "SocketCloseError" &&
        (!normalOnly || close.code === 1000 || close.code === 1001 || close.code === 1005)
      );
    })
  );
}

function closeOnFailure(writer: Socket.Writer, cause: Cause.Cause<unknown>) {
  if (Cause.hasInterruptsOnly(cause) || isClose(cause, false)) {
    return Effect.void;
  }
  return Effect.suspend(() => writer.write(new Socket.CloseEvent(1011))).pipe(
    Effect.catchCause(() => Effect.logWarning("WebSocket error-close failed")),
  );
}

/**
 * Serves one WebSocket connection, wherever its `Socket` came from: reads frames, dispatches each
 * one and writes the replies. `acquire` yields the socket inside the connection's scope.
 */
export function serveConnection(
  handlers: readonly HandlerClass[],
  codec: WsCodec,
  envelope?: Schema.Constraint,
) {
  const decodeEnvelope = envelope ? Schema.decodeUnknownEffect(envelope) : undefined;
  return (
    bus: EventBus,
    module: ModuleClass,
    acquire: Effect.Effect<Socket.Socket, unknown, Scope.Scope>,
    request?: HttpServerRequest.HttpServerRequest,
  ) => {
    const step = <A, E, R>(name: string, work: () => Effect.Effect<A, E, R>) =>
      Effect.catchCause(Effect.suspend(work), (cause) =>
        isClose(cause, true) || Cause.hasInterruptsOnly(cause)
          ? Effect.failCause(cause)
          : bus.reportError(cause, { source: "ws", module, step: name }),
      );
    const connection = Effect.gen(function* () {
      const dispatchFrame = yield* step("ws.prepare", () =>
        Effect.sync(() => prepareFrameDispatch(bus, module, handlers, codec, decodeEnvelope)),
      );
      const socket = yield* step("ws.upgrade", () => acquire);
      const reader = yield* step("ws.reader", () => socket.reader);
      const writer = yield* step("ws.writer", () => socket.writer);
      const frame = Effect.fnUntraced(function* (rawMessage: WsFrame) {
        const processing = { step: "ws.dispatch" };
        // Frames are top-level operations (flat topology): the enclosing
        // request envelope is host plumbing, not a parent application event.
        const reply = yield* dispatchFrame(
          rawMessage,
          { ...(request && { request }), socket },
          processing,
        ).pipe(
          Effect.provideService(CurrentLifecycleContext, undefined),
          Effect.catchCause((cause) =>
            isClose(cause, true) || Cause.hasInterruptsOnly(cause)
              ? Effect.failCause(cause)
              : bus.reportError(cause, { source: "ws", module, step: processing.step }),
          ),
        );
        if (reply !== undefined) {
          yield* step("ws.write", () => writer.write(reply as WsFrame));
        }
      });
      return yield* Effect.gen(function* () {
        while (true) {
          const frames = yield* step("ws.read", () => reader.pull);
          for (const rawMessage of frames) {
            yield* frame(rawMessage);
          }
        }
      }).pipe(Effect.onError((cause) => closeOnFailure(writer, cause)));
    }).pipe(
      Effect.catchCauseIf(
        (cause) => isClose(cause, true),
        () => Effect.void,
      ),
    );
    // Report release defects at their own boundary, never the connection failure a second time.
    return Effect.acquireUseRelease(
      Scope.make(),
      (scope) => Scope.provide(connection, scope),
      (scope, exit) => step("ws.cleanup", () => Scope.close(scope, exit)),
    );
  };
}
