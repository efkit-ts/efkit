import { Cluster, Redis } from "ioredis";

/** An `ioredis` client or cluster the application created, as opposed to options to open one. */
export const isBullMqClient = (value: unknown): value is Redis | Cluster =>
  value instanceof Redis || value instanceof Cluster;
