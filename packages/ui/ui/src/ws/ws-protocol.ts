import type { PatternGroup } from "@efkit/event-bus";
import { parseEventPattern, patternGroup } from "@efkit/event-bus";
import { Cause, Exit } from "effect";
import * as Socket from "effect/socket/Socket";
import type { WsListener, WsOptions } from "./types.js";
import type { WsHeartbeat } from "./ws-heartbeat.js";
import { resolveWsUrl } from "./ws-url.js";

export interface Subscription {
  readonly selector: PatternGroup<string>;
  readonly listeners: Set<WsListener>;
  readonly server: boolean;
}

export interface ActiveSession {
  readonly socketId: string;
  readonly write: (text: string) => void;
  heartbeat?: WsHeartbeat | undefined;
}

type SessionResultKind = "close" | "open-error" | "error" | "config" | "heartbeat" | "interrupted";

export interface SessionResult {
  readonly opened: boolean;
  readonly socketId?: string | undefined;
  readonly kind: SessionResultKind;
  readonly code?: number | undefined;
  readonly reason?: string | undefined;
  readonly error?: string | undefined;
}

const heartbeatTimeout = Symbol("efkit.ui.ws.heartbeatTimeout");

function createSelector(pattern: string): PatternGroup<string> {
  return patternGroup([{ pattern: parseEventPattern(pattern), value: pattern }]);
}

function messageOf(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function defaultWebSocket(
  url: string,
  protocols?: string | readonly string[],
): Socket.WebSocketLike {
  const Constructor = globalThis.WebSocket;
  if (typeof Constructor !== "function") {
    throw new Error("WebSocket is unavailable in this environment");
  }
  const list =
    protocols === undefined || typeof protocols === "string" ? protocols : [...protocols];
  return new Constructor(url, list) as unknown as Socket.WebSocketLike;
}

function resolveUrl(options: WsOptions): string {
  const url = typeof options.url === "function" ? options.url() : options.url;
  return resolveWsUrl(url);
}

function parseFrame(raw: string | Uint8Array): unknown {
  const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
  return JSON.parse(text) as unknown;
}

function classifyExit(
  exit: Exit.Exit<void, unknown>,
  opened: boolean,
  socketId: string | undefined,
): SessionResult {
  const base = {
    opened,
    ...(socketId === undefined ? {} : { socketId }),
  };
  if (Exit.isSuccess(exit)) {
    return { ...base, kind: "interrupted" };
  }
  if (Cause.hasInterruptsOnly(exit.cause)) {
    return { ...base, kind: "interrupted" };
  }
  const error = Cause.squash(exit.cause);
  if (error === heartbeatTimeout) {
    return {
      ...base,
      kind: "heartbeat",
      code: 1006,
      reason: "heartbeat timeout",
      error: "WebSocket heartbeat timed out",
    };
  }
  if (Socket.isSocketError(error)) {
    const reason = error.reason;
    if (reason._tag === "SocketCloseError") {
      return {
        ...base,
        kind: "close",
        code: reason.code,
        ...(reason.closeReason === undefined ? {} : { reason: reason.closeReason }),
      };
    }
    return {
      ...base,
      kind: reason._tag === "SocketOpenError" ? "open-error" : "error",
      error: error.message,
    };
  }
  return {
    ...base,
    kind: opened ? "error" : "config",
    error: messageOf(error),
  };
}

function cleanClose(result: SessionResult): boolean {
  return result.kind === "close" && (result.code === 1000 || result.code === 1001);
}

/** Protocol-level helpers shared by the WebSocket session and reconnect loop. */
export const wsProtocol = {
  heartbeatTimeout,
  createSelector,
  messageOf,
  defaultWebSocket,
  resolveUrl,
  parseFrame,
  classifyExit,
  cleanClose,
} as const;
