import { Effect } from "effect";
import type { WsCloseInfo, WsDisconnectedData, WsEvent, WsOptions, WsState } from "./types.js";
import { localWsEvent } from "./ws-local-event.js";
import { wsNetwork } from "./ws-network.js";
import { wsProtocol, type SessionResult } from "./ws-protocol.js";
import { wsRetry } from "./ws-retry.js";

export interface WsReconnectHost {
  readonly options: WsOptions;
  readonly reconnect: boolean;
  readonly reconnectDelay: number;
  readonly reconnectMaxDelay: number;
  readonly maxRetries: number;
  readonly update: (patch: Partial<WsState>) => void;
  readonly emit: (event: WsEvent) => void;
  readonly runSession: (gen: number) => Effect.Effect<SessionResult>;
  readonly isCurrent: (gen: number) => boolean;
  readonly setDesired: (value: boolean) => void;
  readonly hasConnected: () => boolean;
  readonly onFinished: (gen: number) => void;
}

/** Reconnect loop around one session runner. */
export function createWsReconnectLoop(host: WsReconnectHost) {
  const runLoop = (gen: number): Effect.Effect<void> =>
    Effect.gen(function* () {
      yield* Effect.yieldNow;
      let retryAttempt = 0;
      while (host.isCurrent(gen)) {
        if (wsNetwork.isOffline()) {
          host.update({
            status: "offline",
            socketId: null,
            retryAttempt: 0,
            nextRetryAt: null,
          });
          return;
        }
        host.update({
          status: retryAttempt > 0 || host.hasConnected() ? "reconnecting" : "connecting",
          socketId: null,
          retryAttempt,
          nextRetryAt: null,
        });
        const result = yield* host.runSession(gen);
        if (!host.isCurrent(gen) || result.kind === "interrupted") {
          return;
        }
        const clean = wsProtocol.cleanClose(result);
        const retryContext = {
          ...(result.code === undefined ? {} : { code: result.code }),
          ...(result.reason === undefined ? {} : { reason: result.reason }),
          wasClean: clean,
          attempt: retryAttempt,
        };
        const canRetry =
          result.kind !== "config" &&
          wsRetry.shouldRetry(retryContext, {
            reconnect: host.reconnect,
            ...(host.options.retryOnClose === undefined
              ? {}
              : { retryOnClose: host.options.retryOnClose }),
          });
        const nextRetry = retryAttempt + 1;
        const willRetry = canRetry && nextRetry <= host.maxRetries;
        const lastClose: WsCloseInfo = {
          ...(result.code === undefined ? {} : { code: result.code }),
          ...(result.reason === undefined ? {} : { reason: result.reason }),
          wasClean: clean,
          willRetry,
          at: Date.now(),
        };
        if (result.opened) {
          const disconnected: WsDisconnectedData = {
            socketId: result.socketId ?? null,
            ...(result.code === undefined ? {} : { code: result.code }),
            ...(result.reason === undefined ? {} : { reason: result.reason }),
            willRetry,
          };
          host.emit(localWsEvent<WsDisconnectedData>("disconnected", disconnected));
        }
        const error = result.error ?? null;
        if (!willRetry) {
          host.setDesired(false);
          host.update({
            status: "closed",
            socketId: null,
            retryAttempt,
            nextRetryAt: null,
            lastClose,
            error,
          });
          return;
        }
        retryAttempt = nextRetry;
        const delay = wsRetry.delay(retryAttempt, host.reconnectDelay, host.reconnectMaxDelay);
        host.update({
          status: "reconnecting",
          socketId: null,
          retryAttempt,
          nextRetryAt: Date.now() + delay,
          lastClose,
          error,
        });
        if (delay > 0) {
          yield* Effect.sleep(delay);
        } else {
          yield* Effect.yieldNow;
        }
      }
    }).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          host.onFinished(gen);
        }),
      ),
    );

  return { runLoop };
}
