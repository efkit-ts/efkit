import type { HandlerClass } from "@efkit/events";
import type * as HttpRouter from "effect/http/HttpRouter";
import { UseMiddleware } from "@efkit/events";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import { HttpSseMiddleware, type SseMiddlewareOptions } from "../middleware/sse.js";
import { Get } from "./get.js";

export type SseOptions = SseMiddlewareOptions;

function preserveAsyncIterable(result: unknown) {
  // An Effect success value is not interpreted as Efkit generator syntax.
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
