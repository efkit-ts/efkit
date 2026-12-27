import { Context, Effect, Layer } from "effect";
import type { ChannelClient, ChannelOptions, ChannelService, ChannelToken } from "./types.js";
import { clientServices } from "../services/client-services.js";
import { createChannelRuntime } from "./channel-runtime.js";

let sequence = 0;

/** Registers a UI message channel layer for browser startup and returns its distinct service token. */
export function createChannel<Events>(
  name: string,
  options: ChannelOptions = {},
): ChannelService<Events> {
  const id = ++sequence;
  const token = Context.Service<ChannelToken<Events>, ChannelClient<Events>>(
    `efkit/ui/ChannelService#${id}`,
  );
  const layer = Layer.effect(
    token,
    Effect.gen(function* () {
      const runtime = createChannelRuntime<Events>(name, options);
      yield* Effect.addFinalizer(() => Effect.sync(runtime.dispose));
      return runtime.client;
    }),
  );
  clientServices.register(layer);
  return Object.assign(token, { layer });
}
