import type { CapabilitySpec } from "../dtos/capability.dto.js";

export const capabilities: readonly CapabilitySpec[] = [
  { capability: "plain", adapters: [], addable: false, detect: /$^/ },
  { capability: "http", adapters: [], addable: true, detect: /@UseHttp\(/ },
  { capability: "events", adapters: [], addable: true, detect: /@UseEvents\(/ },
  { capability: "health", adapters: [], addable: true, detect: /@UseHealth\(/ },
  { capability: "cli", adapters: [], addable: true, detect: /@UseCli\(/ },
  {
    capability: "graphql",
    adapters: ["yoga", "apollo"],
    addable: true,
    detect: /@UseGraphql\(/,
    template: "default",
  },
  {
    capability: "messaging",
    adapters: ["socketio", "kafka", "custom"],
    addable: true,
    detect: /@UseMessaging\(/,
  },
  {
    capability: "rpc",
    adapters: ["grpc", "trpc", "custom"],
    addable: true,
    detect: /@Use(Rpc|Grpc|Trpc)\(/,
  },
  {
    capability: "tasks",
    adapters: ["in-process", "bullmq", "agenda"],
    addable: true,
    detect: /@UseTasks\(/,
  },
  {
    capability: "client",
    adapters: ["fetch", "grpc", "kafka", "custom"],
    addable: true,
    detect: /@UseClient\(/,
  },
];
