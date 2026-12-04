import { UseLayer } from "@efkit/core";
import { Layer } from "effect";
import { RateLimiter } from "effect/persistence";

export function UseRateLimiter<E, R>(store?: Layer.Layer<RateLimiter.RateLimiterStore, E, R>) {
  return UseLayer(RateLimiter.layer.pipe(Layer.provide(store ?? RateLimiter.layerStoreMemory)));
}
