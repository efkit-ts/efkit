import { UiPageEnvironment } from "@efkit/ui-platform";
import { Layer, ManagedRuntime } from "effect";

/** The browser's environment, with the way to release what its Layer acquired. */
export type UiClientEnvironment = UiPageEnvironment & { dispose(): Promise<void> };

/**
 * The environment of the browser: one Layer, built once and kept built until `dispose`, so a
 * resource the Layer acquires lives as long as the page does; every component reads its services.
 */
export async function createUiClientEnvironment(
  layer: Layer.Layer<never, unknown, never>,
): Promise<UiClientEnvironment> {
  const runtime = ManagedRuntime.make(layer);
  try {
    const context = await runtime.context();
    return Object.assign(UiPageEnvironment.client(context), { dispose: () => runtime.dispose() });
  } catch (error) {
    await runtime.dispose();
    throw error;
  }
}
