import { Middleware, OnStage } from "@effex/events";
import { Predicate, Schedule, Stream } from "effect";
import { Sse } from "effect/encoding";
import { HttpServerResponse } from "effect/http";
import type { HttpEventContext } from "../types/context.js";
import { HttpRequestLifecycle } from "../events/request-lifecycle.js";

export interface SseMiddlewareOptions {
  readonly interval?: number | undefined;
}

function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
  return (
    Predicate.hasProperty(value, Symbol.asyncIterator) &&
    typeof value[Symbol.asyncIterator] === "function"
  );
}

function toSseEvent(value: unknown): string {
  const record = Predicate.hasProperty(value, "data") ? value : undefined;
  const event = Predicate.hasProperty(record, "event") ? record.event : undefined;
  const id = Predicate.hasProperty(record, "id") ? record.id : undefined;
  if (
    (typeof event === "string" && /[\r\n]/.test(event)) ||
    (typeof id === "string" && /[\r\n\0]/.test(id))
  ) {
    throw new TypeError("SSE event and id must fit on one line and id must not contain NUL");
  }
  const data = record === undefined ? value : record.data;
  const text = typeof data === "string" ? data : (JSON.stringify(data) ?? "");
  const name = typeof event === "string" ? event : "message";
  const frame = Sse.encoder.write({
    _tag: "Event",
    event: name,
    id: typeof id === "string" ? id : undefined,
    data: text,
  });
  if (name !== "message") {
    return frame;
  }
  // Effect omits the default event name; keep the legacy line after the id line.
  const idEnd = typeof id === "string" ? frame.indexOf("\n") + 1 : 0;
  return `${frame.slice(0, idEnd)}event: message\n${frame.slice(idEnd)}`;
}

@Middleware()
export class HttpSseMiddleware {
  @OnStage(HttpRequestLifecycle, "result")
  stream(context: HttpEventContext, options?: SseMiddlewareOptions) {
    if (!isAsyncIterable(context.result)) {
      throw new TypeError("SSE handler must return an AsyncIterable");
    }
    const source = Stream.fromAsyncIterable(context.result, (cause) => cause);
    const events =
      options?.interval === undefined
        ? source
        : source.pipe(Stream.schedule(Schedule.spaced(options.interval)));
    context.result = HttpServerResponse.stream(
      events.pipe(Stream.map(toSseEvent), Stream.encodeText),
      {
        contentType: "text/event-stream",
        headers: { "cache-control": "no-cache" },
      },
    );
  }
}
