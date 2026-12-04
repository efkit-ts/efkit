import type { Provider, Token } from "@efkit/core/contracts";
import type { JsonRegistry, TaskAdapter } from "@efkit/tasks";
import type { Queue } from "bullmq";
import { serviceKey } from "@efkit/core";
import { createToken } from "@efkit/core/extension";
import { isTaskName } from "@efkit/tasks";
import { Context } from "effect";
import type {
  BullMqConnection,
  BullMqTasksDefinition,
  BullMqTasksOptions,
} from "../types/bullmq.js";
import { isBullMqClient } from "../lib/is-bullmq-client.js";
import { BullMqTasks } from "./bullmq-tasks.js";

const isToken = (value: unknown): boolean =>
  typeof value === "symbol" || typeof value === "function" || Context.isKey(value);

const isOptions = (value: unknown): boolean =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * A BullMQ adapter. Pass it to `UseTasks`; its `queue` is the BullMQ queue it submits to, provided on the
 * declaring module for jobs of your own. `token` names the adapter for injection; one is generated when omitted.
 */
export function bullMqTasks<const S extends JsonRegistry<S>>(
  options: BullMqTasksOptions,
  token = createToken<TaskAdapter<S>>("tasks/bullmq"),
): BullMqTasksDefinition<S> {
  const { connection, jobs, namespace } = options;
  if (!isTaskName(namespace)) {
    throw new TypeError(
      `bullMqTasks needs a namespace of letters, digits, "_", "." and "-": ${String(namespace)}`,
    );
  }
  const injected = isToken(connection);
  if (!injected && !isBullMqClient(connection) && !isOptions(connection)) {
    throw new TypeError(
      "bullMqTasks requires an ioredis client, connection options, or a token that resolves to either",
    );
  }
  const queue = createToken<Queue>(`tasks/bullmq:queue:${String(namespace)}`);
  return {
    token,
    provider: {
      token,
      *use() {
        const resolved = injected
          ? yield* serviceKey(connection as Token<BullMqConnection>)
          : (connection as BullMqConnection);
        return new BullMqTasks(namespace, resolved, jobs);
      },
    } as Provider<TaskAdapter<S>>,
    providers: [
      {
        token: queue,
        *use() {
          const adapter = (yield* serviceKey(token)) as BullMqTasks;
          return adapter.queue;
        },
      },
    ],
    queue,
  };
}
