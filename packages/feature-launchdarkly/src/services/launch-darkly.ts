import type { Token } from "@efkit/core/contracts";
import type { AdapterDefinition } from "@efkit/core/extension";
import type { LDOptions } from "@launchdarkly/node-server-sdk";
import { createToken } from "@efkit/core/extension";
import { init } from "@launchdarkly/node-server-sdk";
import { Effect, Exit } from "effect";
import { LaunchDarklyAdapter } from "./launch-darkly-adapter.js";

/** The options of `launchDarkly`: the client's own, such as `offline`, or the `baseUri`, `streamUri` and `eventsUri` of a local server. */
export type LaunchDarklyOptions = LDOptions;

/**
 * A LaunchDarkly adapter. Its provider creates the client when it acquires, waits until
 * LaunchDarkly is initialized and closes the client at shutdown. The wait lasts at most the
 * client's `timeout` in seconds, five unless set; a client that is not ready by then fails
 * startup. `token` names the adapter for injection; one is generated when omitted.
 *
 * @example
 * @UseFeatureFlags({ adapter: launchDarkly(sdkKey) })
 */
export function launchDarkly(
  sdkKey: string,
  options: LaunchDarklyOptions = {},
  token: Token<LaunchDarklyAdapter> = createToken<LaunchDarklyAdapter>("feature/launchdarkly"),
): AdapterDefinition<LaunchDarklyAdapter> {
  if (typeof sdkKey !== "string" || sdkKey === "") {
    throw new TypeError("launchDarkly requires an SDK key");
  }
  const provider = {
    token,
    *use() {
      const client = init(sdkKey, options);
      const initialized = yield* Effect.exit(
        // @effect-diagnostics-next-line unknownInEffectCatch:off
        Effect.tryPromise({
          try: () => client.waitForInitialization({ timeout: options.timeout ?? 5 }),
          catch: (error) => error,
        }),
      );
      if (Exit.isFailure(initialized)) {
        client.close();
        return yield* Effect.failCause(initialized.cause);
      }
      return new LaunchDarklyAdapter(client);
    },
    dispose: (adapter: LaunchDarklyAdapter) => adapter.close(),
  };
  return { token, provider };
}
