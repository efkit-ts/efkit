import type { Capability } from "../dtos/capability.dto.js";

export const featureSupport: Readonly<Record<Capability, readonly Capability[]>> = {
  plain: ["http", "events", "messaging", "rpc", "client", "cli", "health", "graphql", "tasks"],
  http: ["events", "messaging", "rpc", "client", "cli", "health", "graphql", "tasks"],
  events: ["http", "messaging", "rpc", "client", "cli", "health", "graphql", "tasks"],
  messaging: ["http", "events", "rpc", "client", "cli", "health", "graphql", "tasks"],
  rpc: ["http", "events", "messaging", "client", "cli", "health", "graphql", "tasks"],
  client: ["http", "events", "messaging", "rpc", "cli", "health", "graphql", "tasks"],
  cli: ["http", "events", "messaging", "rpc", "client", "health", "graphql", "tasks"],
  health: ["http", "events", "messaging", "rpc", "client", "cli", "graphql", "tasks"],
  graphql: ["http", "events", "messaging", "rpc", "client", "cli", "health", "tasks"],
  tasks: ["http", "events", "messaging", "rpc", "client", "cli", "health", "graphql"],
};
