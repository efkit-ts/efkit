import { clientServices } from "@efkit/ui";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import { PageEnvironment } from "../services/page-environment.js";

/** The browser's environment, with the way to release what its Layer acquired. */
export type ClientEnvironment = PageEnvironment & { dispose(): Promise<void> };

/**
 * Builds the declared client layers and explicit services once, keeping their resources until
 * `dispose`. Explicit services override registered clients; later declarations belong to a new environment.
 */
export async function createClientEnvironment(
  layer: Layer.Layer<never, unknown, never> = Layer.empty,
): Promise<ClientEnvironment> {
  const runtime = ManagedRuntime.make(Layer.merge(clientServices.layer, layer));
  try {
    const context = await runtime.context();
    return Object.assign(PageEnvironment.client(context), { dispose: () => runtime.dispose() });
  } catch (error) {
    await runtime.dispose();
    throw error;
  }
}
