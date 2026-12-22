// Test-only replacement for the `@effect/platform-node` entry, used by the Bun projects of vitest.config.ts.
//
// Every export of the real adapter is kept, except `NodeServices`, which comes from
// `@effect/platform-bun`. Suites written against Effect's FileSystem, Path, Stdio, Terminal and
// ChildProcessSpawner then run unedited on the Bun platform, not only on Bun's Node compatibility.
// HTTP hosts come from `#test-host`.
//
// The other namespaces are re-exported from their public subpaths because this module replaces
// the package's main entry: re-exporting from that entry would be a cycle.
export * as NodeServices from "@effect/platform-bun/BunServices";
export * as NodeAddressResolver from "@effect/platform-node/NodeAddressResolver";
export * as NodeChildProcessProxy from "@effect/platform-node/NodeChildProcessProxy";
export * as NodeChildProcessSpawner from "@effect/platform-node/NodeChildProcessSpawner";
export * as NodeClusterHttp from "@effect/platform-node/NodeClusterHttp";
export * as NodeClusterSocket from "@effect/platform-node/NodeClusterSocket";
export * as NodeCrypto from "@effect/platform-node/NodeCrypto";
export * as NodeDatagramSocket from "@effect/platform-node/NodeDatagramSocket";
export * as NodeDns from "@effect/platform-node/NodeDns";
export * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
export * as NodeHttpClient from "@effect/platform-node/NodeHttpClient";
export * as NodeHttpIncomingMessage from "@effect/platform-node/NodeHttpIncomingMessage";
export * as NodeHttpPlatform from "@effect/platform-node/NodeHttpPlatform";
export * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
export * as NodeHttpServerRequest from "@effect/platform-node/NodeHttpServerRequest";
export * as NodeMultipart from "@effect/platform-node/NodeMultipart";
export * as NodeMultipartParser from "@effect/platform-node/NodeMultipartParser";
export * as NodePath from "@effect/platform-node/NodePath";
export * as NodeRedis from "@effect/platform-node/NodeRedis";
export * as NodeRuntime from "@effect/platform-node/NodeRuntime";
export * as NodeSink from "@effect/platform-node/NodeSink";
export * as NodeSocket from "@effect/platform-node/NodeSocket";
export * as NodeSocketServer from "@effect/platform-node/NodeSocketServer";
export * as NodeStdio from "@effect/platform-node/NodeStdio";
export * as NodeStream from "@effect/platform-node/NodeStream";
export * as NodeTerminal from "@effect/platform-node/NodeTerminal";
export * as NodeWorker from "@effect/platform-node/NodeWorker";
export * as NodeWorkerRunner from "@effect/platform-node/NodeWorkerRunner";
export * as NodeWS from "@effect/platform-node/NodeWS";
