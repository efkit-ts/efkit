import type { MessagingCodec } from "@efkit/client";
import type { MessagingAdapter, MessagingConsumeContext, MessagingRecord } from "@efkit/messaging";
import type { Server, Socket } from "socket.io";
import { JsonMessageCodec } from "@efkit/client";
import { cloudEventRecord } from "@efkit/messaging";
import { Deferred, Effect, Exit } from "effect";
import type { SocketIoOptions } from "./socketio.js";

/** Consumes Socket.IO events from a server. It listens on `options.port` when it owns the server. */
export class SocketIoAdapter implements MessagingAdapter {
  readonly codec: MessagingCodec = JsonMessageCodec;

  constructor(
    private readonly server: Server,
    private readonly options: SocketIoOptions,
  ) {}

  consume(
    dispatch: (record: MessagingRecord) => Effect.Effect<void, unknown>,
    _reportError?: unknown,
    context?: MessagingConsumeContext,
  ) {
    const { server, options } = this;
    // A Socket.IO event carries no envelope of its own: the adapter builds one,
    // which needs the application's CloudEvents prefix from MessagingModule.
    const prefix = context?.prefix;
    if (prefix === undefined) {
      return Effect.die(
        new TypeError("Socket.IO messaging requires the application's event prefix"),
      );
    }
    return Effect.gen(function* () {
      const environment = yield* Effect.context<never>();
      const failure = Deferred.makeUnsafe<never, unknown>();
      const namespace = server.of(options.namespace ?? "/");
      const active = new Set<AbortController>();
      const cleanups = new Map<Socket, () => void>();
      const onConnection = (socket: Socket) => {
        const listeners = options.events.map((event) => {
          const listener = (data: unknown, ack?: (result: unknown) => void) => {
            const controller = new AbortController();
            active.add(controller);
            // A Socket.IO event name is the event's name; `messaging` is its namespace.
            const record = cloudEventRecord(
              event,
              { eventName: `messaging:${event}`, data },
              prefix,
              "socketio",
            );
            // Socket.IO callbacks are host boundaries, outside the lifecycle fiber.
            const processing = dispatch(record).pipe(
              Effect.onExit((exit) =>
                Effect.sync(() => {
                  if (!controller.signal.aborted && Exit.isFailure(exit)) {
                    Deferred.doneUnsafe(failure, Effect.failCause(exit.cause));
                  }
                }),
              ),
            );
            void Effect.runPromise(processing.pipe(Effect.provideContext(environment)), {
              signal: controller.signal,
            })
              .then(
                () => {
                  ack?.({ ok: true });
                },
                () => {
                  ack?.({ ok: false });
                },
              )
              .finally(() => {
                active.delete(controller);
              });
          };
          socket.on(event, listener);
          return () => {
            socket.off(event, listener);
          };
        });
        const cleanup = () => {
          for (const remove of listeners) {
            remove();
          }
          socket.off("disconnect", cleanup);
          cleanups.delete(socket);
        };
        cleanups.set(socket, cleanup);
        socket.on("disconnect", cleanup);
      };
      yield* Effect.addFinalizer(() =>
        Effect.gen(function* () {
          namespace.off("connection", onConnection);
          for (const controller of active) {
            controller.abort();
          }
          for (const cleanup of cleanups.values()) {
            cleanup();
          }
          if (options.port !== undefined) {
            yield* Effect.callback<void>((resume) => {
              void server.close(() => resume(Effect.void));
            });
          }
        }),
      );
      namespace.on("connection", onConnection);
      for (const socket of namespace.sockets.values()) {
        onConnection(socket);
      }
      if (options.port !== undefined) {
        server.listen(options.port);
      }
      return Deferred.await(failure);
    });
  }
}
