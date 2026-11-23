import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

export type Transport = "HTTP" | "WebSocket" | "gRPC" | "Messaging";
export type Stack = "Effex/uWS" | "Nest/Fastify" | "Nest/Express";
export type Profile = "Bare" | "Middleware" | "DI";
export type Cell = { stack: Stack; transport: Transport; profile: Profile };
export type Stage = "guard" | "validate" | "result";
export type Input = { value: string };
export type RecordBytes = { destination: string; value: Uint8Array };
export type Application = {
  port?: number;
  deliver?: (record: RecordBytes) => Promise<void>;
  close: () => Promise<void>;
};

const stacks: readonly Stack[] = ["Effex/uWS", "Nest/Fastify", "Nest/Express"];
const transports: readonly Transport[] = ["HTTP", "WebSocket", "gRPC", "Messaging"];
const profiles: readonly Profile[] = ["Bare", "Middleware", "DI"];
const event = "invoke";
const path = "/invoke" as const;
const query = { trial: "benchmark" };
const input = { value: "benchmark-input" };
const reply = { value: "ok" };
const frame = JSON.stringify({ event, data: input });
const decoder = new TextDecoder("utf-8", { fatal: true });

/**
 * Topology per stack: Effex runs one admitted operation per record/frame
 * (flat, transport plan item 3); Nest's CLS genuinely nests a message scope
 * inside its connection scope, which its own audit keeps asserting.
 */
function nestedTopology(cell: Pick<Cell, "stack" | "transport">): boolean {
  return (
    cell.stack !== "Effex/uWS" && (cell.transport === "WebSocket" || cell.transport === "Messaging")
  );
}

function operationAudit(nested: boolean) {
  const ready = Promise.withResolvers<void>();
  const ids = new Set<string>();
  const stores = new Set<object>();
  const finalized = new Set<string>();
  let active = false;
  return {
    get active() {
      return active;
    },
    start() {
      active = true;
    },
    arrive(id: string, store: object, parent?: { id: string; store: object }) {
      assert(id && !ids.has(id), "Concurrent operations shared an ID");
      assert(!stores.has(store), "Concurrent operations shared a store");
      assert.equal(parent !== undefined, nested, "Unexpected operation scope nesting");
      if (parent) {
        assert.notEqual(id, parent.id);
        assert.notEqual(store, parent.store);
      }
      ids.add(id);
      stores.add(store);
      if (ids.size === 2) {
        ready.resolve();
      }
      return ready.promise;
    },
    release(id: string) {
      assert(!finalized.has(id), "Operation resource finalized twice");
      finalized.add(id);
    },
    finish() {
      assert.equal(ids.size, 2, "Both operations must exercise scoped context");
      assert.deepEqual(finalized, ids, "Handler resources must close before operation completion");
      active = false;
    },
  };
}

function prepare(cell: Cell) {
  const { transport, profile } = cell;
  const stages: readonly Stage[] =
    transport === "HTTP" || transport === "gRPC"
      ? ["guard", "validate", "result"]
      : ["validate", "result"];
  const count = profile === "Bare" ? 0 : (profile === "Middleware" ? 48 : 6) / stages.length;
  const skipLookups = process.env.BENCH_SKIP_LOOKUPS === "1";
  const providers = Array.from({ length: profile === "DI" ? 128 : 0 }, (_, id) => ({
    token: Symbol(`benchmark:${id}`),
    value: Object.freeze({ id }),
  }));
  const hooks = stages.flatMap((stage) =>
    Array.from({ length: count }, (_, index) => ({ stage, name: `${stage}:${index}` })),
  );
  const audit: string[] = [];
  let verifying = true;
  let resolve: (token: symbol) => unknown;
  return {
    hooks,
    providers,
    contextAudit: operationAudit(nestedTopology(cell)),
    bind(resolver: (token: symbol) => unknown) {
      resolve = resolver;
    },
    hit(name: string) {
      if (verifying) {
        audit.push(name);
      }
    },
    handle(value: unknown) {
      if (verifying) {
        assert.deepEqual(value, transport === "HTTP" && profile === "Bare" ? undefined : input);
        audit.push("handler");
      }
      if (!skipLookups) {
        for (const provider of providers) {
          const service = resolve(provider.token);
          if (verifying) {
            assert.equal(service, provider.value);
          }
        }
      }
      return reply;
    },
    finishAudit() {
      assert.deepEqual(audit, [
        ...hooks.filter(({ stage }) => stage !== "result").map(({ name }) => name),
        "handler",
        ...hooks.filter(({ stage }) => stage === "result").map(({ name }) => name),
      ]);
      verifying = false;
    },
  };
}

export type Work = ReturnType<typeof prepare>;

export const workload = {
  stacks,
  transports,
  profiles,
  prepare,
  event,
  host: "127.0.0.1",
  path,
  query,
  httpTarget: `${path}?trial=${query.trial}`,
  httpBodyLimit: 1024 * 1024,
  wsFrameLimit: 16 * 1024,
  input,
  reply,
  frame,
  httpBody: JSON.stringify(input),
  proto: fileURLToPath(new URL("../benchmark.proto", import.meta.url)),
  record: { destination: "mock", value: new TextEncoder().encode(frame) },
  decode: (bytes: Uint8Array) =>
    JSON.parse(decoder.decode(bytes)) as { event: string; data: Input },
};
