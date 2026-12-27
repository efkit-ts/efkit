import type { CloudEvent } from "@efkit/events";
import {
  CloudEventCodec,
  eventPrefixFromConfig,
  parseEventPattern,
  patternGroup,
} from "@efkit/events";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type { WsHub, WsHubConnection } from "../types/ws-hub.js";
import type { WsCodec } from "../types/ws.js";

interface PatternSelector {
  select(key: string): { readonly params: Readonly<Record<string, string>> } | undefined;
}

class WsPublishFailure extends Schema.TaggedError<WsPublishFailure>()("WsPublishFailure", {
  message: Schema.String,
  cause: Schema.Unknown,
}) {}

function failure(error: unknown): WsPublishFailure {
  return new WsPublishFailure({
    message: error instanceof Error ? error.message : String(error),
    cause: error,
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    !(value instanceof Uint8Array)
  );
}

function withParams(data: unknown, params: Readonly<Record<string, string>>): unknown {
  if (Object.keys(params).length === 0) {
    return data;
  }
  if (isRecord(data)) {
    return { ...data, ...params };
  }
  return data === undefined ? { ...params } : { data, ...params };
}

/** Creates the per-endpoint hub that matches published events against connection subscriptions. */
export function createWsHub(codec: WsCodec): WsHub {
  const connections = new Set<WsHubConnection>();
  const selectors = new Map<string, PatternSelector>();

  const selectorOf = (source: string): PatternSelector => {
    let selector = selectors.get(source);
    if (selector === undefined) {
      selector = patternGroup([{ pattern: parseEventPattern(source), value: source }]);
      selectors.set(source, selector);
    }
    return selector;
  };

  const paramsFor = (
    subscriptions: ReadonlySet<string>,
    eventName: string,
  ): Record<string, string> | undefined => {
    let matched = false;
    let params: Record<string, string> | undefined;
    for (const source of subscriptions) {
      const hit = selectorOf(source).select(eventName);
      if (hit === undefined) {
        continue;
      }
      matched = true;
      if (Object.keys(hit.params).length > 0) {
        params = { ...params, ...hit.params };
      }
    }
    return matched ? (params ?? {}) : undefined;
  };

  return {
    register(connection) {
      connections.add(connection);
      return () => {
        connections.delete(connection);
      };
    },
    publish(eventName, data, options) {
      return Effect.suspend(() => {
        if (connections.size === 0) {
          return Effect.void;
        }
        return Effect.gen(function* () {
          const prefix = yield* eventPrefixFromConfig;
          const event = yield* Effect.try({
            try: () => CloudEventCodec.create({ eventName, data, ...options }, prefix, "ws"),
            catch: failure,
          });
          for (const connection of connections) {
            const params = paramsFor(connection.subscriptions, eventName);
            if (params === undefined) {
              continue;
            }
            const envelope: CloudEvent =
              Object.keys(params).length === 0
                ? event
                : { ...event, data: withParams(data, params) };
            const frame = yield* Effect.try({
              try: () => codec.encode(envelope),
              catch: failure,
            });
            yield* connection.write(frame).pipe(Effect.catchCause(() => Effect.void));
          }
        });
      });
    },
  };
}
