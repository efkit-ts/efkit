import type { Token } from "@efkit/core/contracts";
import type { AdapterDefinition } from "@efkit/core/extension";
import type { Unleash as UnleashClient, UnleashConfig } from "unleash-client";
import { createToken } from "@efkit/core/extension";
import { Effect } from "effect";
import { Unleash, UnleashEvents } from "unleash-client";
import { UnleashAdapter } from "./unleash-adapter.js";

/** The options of `unleash`: where the server is, its token, and the client's own, such as `refreshInterval` or `disableMetrics`. */
export interface UnleashOptions extends Omit<
  UnleashConfig,
  "appName" | "url" | "customHeaders" | "customHeadersFunction" | "disableAutoStart"
> {
  /** The Unleash API, such as `https://unleash.example.com/api/`. */
  readonly url: string;
  /** The API token the client sends as its `Authorization` header. */
  readonly token: string;
  /** The name Unleash knows this application by; `efkit` when omitted. */
  readonly appName?: string | undefined;
}

/** What the client reported while it started: Unleash answers a failed first read with an event, not a rejection. */
function start(client: UnleashClient) {
  return Effect.gen(function* () {
    const context = yield* Effect.context<never>();
    const reports: unknown[] = [];
    const onStart = (report: unknown) => {
      reports.push(report);
    };
    // Without a listener, an "error" event Node would otherwise rethrow ends the process.
    const onError = (report: unknown) =>
      Effect.runPromise(
        Effect.provideContext(
          Effect.logWarning("Unleash reported an error").pipe(
            Effect.annotateLogs({
              report: report instanceof Error ? report.message : String(report),
            }),
          ),
          context,
        ),
      );
    client.on(UnleashEvents.Warn, onStart);
    client.on(UnleashEvents.Error, onStart);
    // @effect-diagnostics-next-line unknownInEffectCatch:off
    yield* Effect.tryPromise({ try: () => client.start(), catch: (error) => error });
    client.off(UnleashEvents.Warn, onStart);
    client.off(UnleashEvents.Error, onStart);
    client.on(UnleashEvents.Error, onError);
    const [first, ...rest] = reports;
    if (first !== undefined) {
      client.destroy();
      return yield* Effect.fail(
        rest.length
          ? new AggregateError([first, ...rest], "Unleash reported an error during start")
          : first,
      );
    }
  });
}

/**
 * An Unleash adapter. Its provider creates the client when it acquires, waits until the client
 * has read its toggles and closes the client at shutdown. `token` names the adapter for
 * injection; one is generated when omitted.
 *
 * @example
 * @UseFeatureFlags({ adapter: unleash({ url, token }) })
 */
export function unleash(
  options: UnleashOptions,
  token: Token<UnleashAdapter> = createToken<UnleashAdapter>("feature/unleash"),
): AdapterDefinition<UnleashAdapter> {
  const { url, token: secret, appName = "efkit", ...config } = options ?? {};
  if (typeof url !== "string" || url === "") {
    throw new TypeError("unleash requires the Unleash server URL");
  }
  if (typeof secret !== "string" || secret === "") {
    throw new TypeError("unleash requires an API token");
  }
  const provider = {
    token,
    *use() {
      const client = new Unleash({
        ...config,
        appName,
        url,
        customHeaders: { Authorization: secret },
        disableAutoStart: true,
      });
      yield* start(client);
      return new UnleashAdapter(client);
    },
    dispose: (adapter: UnleashAdapter) => adapter.destroy(),
  };
  return { token, provider };
}
