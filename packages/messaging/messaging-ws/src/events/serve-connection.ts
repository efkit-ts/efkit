import type { ModuleClass } from "@efkit/core/contracts";
import type { EventBus, HandlerClass } from "@efkit/events";
import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import { CurrentLifecycleContext } from "@efkit/core/runtime";
import { eventPrefixFromConfig } from "@efkit/events";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Scope from "effect/Scope";
import * as Socket from "effect/socket/Socket";
import type { WsHub } from "../types/ws-hub.js";
import type { WsCodec, WsFrame } from "../types/ws.js";
import type { FrameProcessing } from "./prepare-frame-dispatch.js";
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
export function serveConnection(handlers: readonly HandlerClass[], codec: WsCodec, hub: WsHub) {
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
      // The application's CloudEvents prefix is read once per connection: a
      // frame is matched against it and a reply is typed with it.
      const prefix = yield* step("ws.prepare", () => eventPrefixFromConfig);
      const subscriptions = new Set<string>();
      const dispatchFrame = prepareFrameDispatch(
        bus,
        module,
        handlers,
        codec,
        prefix,
        subscriptions,
      );
      const socket = yield* step("ws.upgrade", () => acquire);
      const reader = yield* step("ws.reader", () => socket.reader);
      const writer = yield* step("ws.writer", () => socket.writer);
      const unregister = hub.register({
        subscriptions,
        write: (frame) => writer.write(frame),
      });
      yield* Effect.addFinalizer(() => Effect.sync(unregister));
      const frame = Effect.fnUntraced(function* (rawMessage: WsFrame) {
        const processing: FrameProcessing = { step: "ws.dispatch" };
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
              : bus.reportError(cause, {
                  source: "ws",
                  module,
                  step: processing.step,
                  ...(processing.envelope && { event: processing.envelope }),
                }),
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
