import type { Capability } from "../dtos/capability.dto.js";

export const featureSupport: Readonly<Record<Capability, readonly Capability[]>> = {
  plain: ["http", "events", "messaging", "rpc", "client", "cli", "health", "graphql"],
  http: ["events", "messaging", "rpc", "client", "cli", "health", "graphql"],
  events: ["http", "messaging", "rpc", "client", "cli", "health", "graphql"],
  messaging: ["http", "events", "rpc", "client", "cli", "health", "graphql"],
  rpc: ["http", "events", "messaging", "client", "cli", "health", "graphql"],
  client: ["http", "events", "messaging", "rpc", "cli", "health", "graphql"],
  cli: ["http", "events", "messaging", "rpc", "client", "health", "graphql"],
  health: ["http", "events", "messaging", "rpc", "client", "cli", "graphql"],
  graphql: ["http", "events", "messaging", "rpc", "client", "cli", "health"],
};
