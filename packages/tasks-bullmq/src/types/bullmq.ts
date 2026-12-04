import type { Token } from "@efkit/core/contracts";
import type { TypedToken } from "@efkit/core/extension";
import type { JsonRegistry, TaskAdapter, TaskAdapterDefinition, TaskSchemas } from "@efkit/tasks";
import type { JobsOptions, Queue } from "bullmq";
import type { Cluster, Redis, RedisOptions } from "ioredis";

/** What the adapter connects with: a client the application owns, or the options to open one. */
export type BullMqConnection = Redis | Cluster | RedisOptions;

/** BullMQ job options for every job the adapter adds. */
export type BullMqJobOptions = Pick<
  JobsOptions,
  "attempts" | "backoff" | "removeOnComplete" | "removeOnFail"
>;

export interface BullMqTasksOptions {
  /** An `ioredis` client or cluster, the options to open one, or a token that resolves to either. */
  readonly connection: BullMqConnection | Token<BullMqConnection>;
  /** The queue this registration shares with its other workers. Required; there is no default. */
  readonly namespace: string;
  /** Retries, backoff and retention of the jobs the adapter adds. One attempt by default. */
  readonly jobs?: BullMqJobOptions;
}

/** What `bullMqTasks()` returns: the adapter definition, and the queue it submits to under a token. */
export interface BullMqTasksDefinition<S extends TaskSchemas> extends TaskAdapterDefinition<S> {
  /** The queue the adapter submits to, for jobs of your own through the same connection. */
  readonly queue: TypedToken<Queue>;
}

export type { JsonRegistry, TaskAdapter };
