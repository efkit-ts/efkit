import type { Context } from "effect";
import { UiPageEnvironment } from "@efkit/ui-platform";
import { Effect, Layer } from "effect";

/** The environment of the browser: one Layer, built once; every component reads its services. */
export async function createUiClientEnvironment(layer: Layer.Layer<never, unknown, never>) {
  const context = await Effect.runPromise(Effect.scoped(Layer.build(layer)));
  return UiPageEnvironment.client(context as Context.Context<never>);
}
