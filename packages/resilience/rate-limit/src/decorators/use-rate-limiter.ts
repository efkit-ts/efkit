import { UseLayer } from "@efkit/core";
import * as Layer from "effect/Layer";
import { RateLimiter } from "effect/persistence";

export function UseRateLimiter<E, R>(store?: Layer.Layer<RateLimiter.RateLimiterStore, E, R>) {
  return UseLayer(RateLimiter.layer.pipe(Layer.provide(store ?? RateLimiter.layerStoreMemory)));
}
