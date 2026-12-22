import { Layer } from "effect";

const layers = new Set<Layer.Layer<never, unknown, never>>();

/** @internal Client declarations consumed when a browser environment starts. */
export const clientServices = {
  register(layer: Layer.Layer<never, unknown, never>): void {
    layers.add(layer);
  },
  get layer(): Layer.Layer<never, unknown, never> {
    return Layer.mergeAll(Layer.empty, ...layers);
  },
};
