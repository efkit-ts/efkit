import * as Layer from "effect/Layer";

export function isLayer(value: unknown): value is Layer.Layer<never, unknown, unknown> {
  return Layer.isLayer(value);
}
