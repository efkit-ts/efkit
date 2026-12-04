import type { Token } from "@efkit/core/contracts";
import type { MessagingAdapterDefinition } from "@efkit/messaging";
import type { Schema } from "effect";
import { createToken } from "@efkit/core/extension";
import { Context, Effect } from "effect";
import { Kafka as KafkaDriver } from "kafkajs";
import type { KafkaAdapterOptions } from "../types/kafka.js";
import { KafkaAdapter } from "./kafka-adapter.js";

export interface KafkaOptions extends KafkaAdapterOptions {
  readonly connection: KafkaDriver | Token<KafkaDriver>;
  readonly envelope?: Schema.Constraint;
}

/**
 * A Kafka adapter. Pass it to `UseMessaging` to consume, and its `token` to `UseClient` to
 * publish; both use one connection. `token` names it for injection; one is generated when omitted.
 */
export function kafka(
  options: KafkaOptions,
  token: Token<KafkaAdapter> = createToken<KafkaAdapter>("messaging/kafka"),
): MessagingAdapterDefinition<KafkaAdapter> {
  const { connection, envelope, ...adapter } = options;
  const injected =
    typeof connection === "symbol" || typeof connection === "function" || Context.isKey(connection);
  if (!injected && !(connection instanceof KafkaDriver)) {
    throw new TypeError("kafka requires a Kafka driver instance or injection token");
  }
  return {
    token,
    provider: {
      token,
      inject: injected ? [connection] : [],
      useEffect: (injectedDriver: KafkaDriver) => {
        const driver = injected ? injectedDriver : (connection as KafkaDriver);
        return driver instanceof KafkaDriver
          ? KafkaAdapter.make(driver, adapter)
          : // @effect-diagnostics-next-line globalErrorInEffectFailure:off
            Effect.fail(new TypeError("Kafka connection must be a Kafka driver instance"));
      },
    },
    channels: (adapter.topics ?? []).map((topic) =>
      typeof topic === "string" ? topic : topic.source,
    ),
    ...(envelope !== undefined && { envelope }),
  };
}
