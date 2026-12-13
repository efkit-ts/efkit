import { Layer } from "effect";

export function isLayer(value: unknown): value is Layer.Layer<never, unknown, unknown> {
  return Layer.isLayer(value);
}
