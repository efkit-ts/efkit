import type { Token } from "@efkit/core/contracts";
import type { AdapterDefinition } from "@efkit/core/extension";
import { createToken } from "@efkit/core/extension";
import { Context, Effect } from "effect";
import { Kafka } from "kafkajs";
import type { KafkaClientAdapterOptions } from "../types/kafka.js";
import { KafkaClientAdapter } from "./kafka-client-adapter.js";

export interface KafkaClientOptions extends KafkaClientAdapterOptions {
  readonly connection: Kafka | Token<Kafka>;
}

/**
 * A publish-only Kafka adapter: `UseClient({ token, adapter: kafkaClient({ connection }) })`.
 * It never opens a consumer. Use `kafka()` from `@efkit/messaging-kafka` to also consume.
 */
export function kafkaClient(
  options: KafkaClientOptions,
  token: Token<KafkaClientAdapter> = createToken<KafkaClientAdapter>("client/kafka"),
): AdapterDefinition<KafkaClientAdapter> {
  const { connection, ...adapter } = options;
  const injected =
    typeof connection === "symbol" || typeof connection === "function" || Context.isKey(connection);
  if (!injected && !(connection instanceof Kafka)) {
    throw new TypeError("kafkaClient requires a Kafka driver instance or injection token");
  }
  return {
    token,
    provider: {
      token,
      inject: injected ? [connection] : [],
      useEffect: (injectedDriver: Kafka) => {
        const driver = injected ? injectedDriver : (connection as Kafka);
        return driver instanceof Kafka
          ? KafkaClientAdapter.make(driver, adapter)
          : // @effect-diagnostics-next-line globalErrorInEffectFailure:off
            Effect.fail(new TypeError("Kafka connection must be a Kafka driver instance"));
      },
    },
  };
}
