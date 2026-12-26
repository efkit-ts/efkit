import { Effect } from "effect";
import * as Socket from "effect/socket/Socket";
import type { WsConnectedData, WsEvent, WsOptions, WsState } from "./types.js";
import { wsControl } from "./ws-control.js";
import { startWsHeartbeat } from "./ws-heartbeat.js";
import { newWsId } from "./ws-id.js";
import { localWsEvent } from "./ws-local-event.js";
import {
  wsProtocol,
  type ActiveSession,
  type SessionResult,
  type Subscription,
} from "./ws-protocol.js";

export interface WsSessionHost {
  readonly options: WsOptions;
  readonly heartbeat: { readonly interval: number; readonly timeout: number } | undefined;
  readonly subscriptions: ReadonlyMap<string, Subscription>;
  readonly update: (patch: Partial<WsState>) => void;
  readonly emit: (event: WsEvent) => void;
  readonly handleFrame: (raw: string | Uint8Array, active: ActiveSession) => void;
  readonly generation: () => number;
  readonly hasConnected: () => boolean;
  readonly setHasConnected: (value: boolean) => void;
  readonly getSession: () => ActiveSession | undefined;
  readonly setSession: (session: ActiveSession | undefined) => void;
}

/** Runs one WebSocket connection attempt and classifies its exit. */
export function createWsSession(host: WsSessionHost) {
  const runSession = (gen: number): Effect.Effect<SessionResult> =>
    Effect.gen(function* () {
      let url: string;
      try {
        url = wsProtocol.resolveUrl(host.options);
      } catch (error) {
        return {
          opened: false,
          kind: "config",
          error: wsProtocol.messageOf(error),
        } satisfies SessionResult;
      }
      const constructor = host.options.webSocket ?? wsProtocol.defaultWebSocket;
      const protocols =
        host.options.protocols === undefined
          ? undefined
          : typeof host.options.protocols === "string"
            ? host.options.protocols
            : [...host.options.protocols];
      const openTimeout = host.options.openTimeout ?? 10_000;
      let opened = false;
      let socketId: string | undefined;
      let heartbeatFail: (() => void) | undefined;

      const exit = yield* Effect.exit(
        Effect.scoped(
          Effect.gen(function* () {
            const socket = yield* Socket.makeWebSocket(url, {
              openTimeout,
              ...(protocols === undefined ? {} : { protocols }),
            });
            const reader = yield* socket.reader;
            const writer = yield* socket.writer;
            const id = newWsId();
            const reconnected = host.hasConnected();
            opened = true;
            socketId = id;
            host.setHasConnected(true);
            const active: ActiveSession = {
              socketId: id,
              write: (text) => {
                void Effect.runPromise(writer.write(text)).catch(() => undefined);
              },
            };
            host.setSession(active);
            yield* Effect.addFinalizer(() =>
              Effect.sync(() => {
                active.heartbeat?.stop();
                if (host.getSession() === active) {
                  host.setSession(undefined);
                }
              }),
            );
            host.update({
              status: "connected",
              socketId: id,
              retryAttempt: 0,
              nextRetryAt: null,
              error: null,
            });
            for (const [pattern, subscription] of host.subscriptions) {
              if (subscription.server) {
                active.write(wsControl.subscribe(pattern));
              }
            }
            host.emit(localWsEvent<WsConnectedData>("connected", { socketId: id, reconnected }));
            if (host.heartbeat !== undefined) {
              active.heartbeat = startWsHeartbeat({
                interval: host.heartbeat.interval,
                timeout: host.heartbeat.timeout,
                send: (frame) => active.write(frame),
                onTimeout: () => heartbeatFail?.(),
              });
            }
            const heartbeatFailure = Effect.callback<never, typeof wsProtocol.heartbeatTimeout>(
              (resume) => {
                heartbeatFail = () => resume(Effect.fail(wsProtocol.heartbeatTimeout));
                return Effect.sync(() => {
                  heartbeatFail = undefined;
                });
              },
            );
            const readLoop = Effect.gen(function* () {
              while (true) {
                const frames = yield* reader.pull;
                for (const frame of frames) {
                  host.handleFrame(frame, active);
                }
              }
            });
            return yield* Effect.raceFirst(readLoop, heartbeatFailure);
          }),
        ).pipe(
          Effect.provideService(Socket.WebSocketConstructor, (url, protocols) =>
            constructor(url, protocols as string | readonly string[] | undefined),
          ),
        ),
      );
      if (gen !== host.generation()) {
        return { opened, kind: "interrupted" };
      }
      return wsProtocol.classifyExit(exit, opened, socketId);
    });

  return { runSession };
}
