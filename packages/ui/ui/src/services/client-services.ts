import { Layer } from "effect";

const layers = new Set<Layer.Layer<never, unknown, never>>();

/** Client layers registered by client factories and provided when a browser environment starts. */
export const clientServices = {
  register(layer: Layer.Layer<never, unknown, never>): void {
    layers.add(layer);
  },
  get layer(): Layer.Layer<never, unknown, never> {
    return Layer.mergeAll(Layer.empty, ...layers);
  },
};
