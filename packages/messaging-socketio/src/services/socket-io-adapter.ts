import type { MessagingCodec } from "@effex/client";
import type { MessagingAdapter, MessagingRecord } from "@effex/messaging";
import type { Server, Socket } from "socket.io";
import { JsonMessageCodec } from "@effex/client";
import { Deferred, Effect, Exit } from "effect";
import type { SocketIoOptions } from "./socketio.js";

/** Consumes Socket.IO events from a server. It listens on `options.port` when it owns the server. */
export class SocketIoAdapter implements MessagingAdapter {
  readonly codec: MessagingCodec = JsonMessageCodec;

  constructor(
    private readonly server: Server,
    private readonly options: SocketIoOptions,
  ) {}

  consume(dispatch: (record: MessagingRecord) => Effect.Effect<void, unknown>) {
    const { server, options } = this;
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
            const record = {
              destination: event,
              value: new TextEncoder().encode(JSON.stringify({ eventName: event, data })),
            };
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
