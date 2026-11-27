import type { Token } from "@effex/core/contracts";
import type { ConsumerServerDefinition, MessagingConsumer } from "@effex/messaging";
import type { Socket } from "socket.io";
import { JsonMessageCodec } from "@effex/messaging";
import { Context, Deferred, Effect, Exit } from "effect";
import { Server } from "socket.io";

export interface SocketIoOptions {
  readonly connection: Server | Token<Server>;
  readonly events: readonly string[];
  readonly namespace?: string;
  /** When supplied, this registration owns listening and closes the server. */
  readonly port?: number;
}

function consumer(server: Server, options: SocketIoOptions): MessagingConsumer {
  return {
    consume: (dispatch) =>
      Effect.gen(function* () {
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
      }),
  };
}

export function socketio(options: SocketIoOptions): ConsumerServerDefinition {
  const { connection } = options;
  const token =
    typeof connection === "symbol" || typeof connection === "function" || Context.isKey(connection);
  if (
    (!token && !(connection instanceof Server)) ||
    !options.events?.length ||
    options.events.some((event) => typeof event !== "string" || !event)
  ) {
    throw new TypeError("socketio requires a Socket.IO Server connection and event names");
  }
  return {
    codec: JsonMessageCodec,
    channels: options.events,
    inject: token ? [connection] : [],
    acquire: (injected: Server) =>
      Effect.sync(() => {
        const server = token ? injected : (connection as Server);
        if (!(server instanceof Server)) {
          throw new TypeError("socketio connection must resolve to a Socket.IO Server");
        }
        return consumer(server, options);
      }),
  };
}
