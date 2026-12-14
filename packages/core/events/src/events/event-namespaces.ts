/** The internal namespaces a CloudEvents `type` carries, each a dispatch source. */
export const eventNamespaces: readonly string[] = Object.freeze([
  "http",
  "messaging",
  "ws",
  "tasks",
  "grpc",
  "trpc",
  "jsonrpc",
  "graphql",
  "cli",
]);
