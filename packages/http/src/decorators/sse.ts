import type { HandlerClass } from "@effex/events";
import type { HttpRouter } from "effect/http";
import { UseMiddleware } from "@effex/events";
import { Effect, Predicate } from "effect";
import { HttpSseMiddleware, type SseMiddlewareOptions } from "../middleware/sse.js";
import { Get } from "./get.js";

export type SseOptions = SseMiddlewareOptions;

function preserveAsyncIterable(result: unknown) {
  // An Effect success value is not interpreted as Effex generator syntax.
  return Predicate.hasProperty(result, Symbol.asyncIterator) ? Effect.succeed(result) : result;
}

export function Sse(path: HttpRouter.PathInput, { interval }: SseOptions = {}) {
  if (interval !== undefined && (!Number.isFinite(interval) || interval <= 0)) {
    throw new TypeError("SSE interval must be a positive number of milliseconds");
  }
  return (target: HandlerClass): void => {
    const handle: unknown = target.prototype.handle;
    if (typeof handle !== "function") {
      throw new TypeError(`${target.name} must declare an SSE handle method`);
    }
    Get(path)(target);
    UseMiddleware(HttpSseMiddleware, { interval })(target);
    Object.defineProperty(target.prototype, "handle", {
      configurable: true,
      writable: true,
      value(this: unknown, context: unknown) {
        const result: unknown = Reflect.apply(handle, this, [context]);
        return Predicate.isPromiseLike(result)
          ? Promise.resolve(result).then(preserveAsyncIterable)
          : preserveAsyncIterable(result);
      },
    });
  };
}
