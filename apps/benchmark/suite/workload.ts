import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import type { Cell, Input, Stage } from "./types.js";
import { dimensions } from "./types.js";

const event = "invoke";
const path = "/invoke" as const;
const query = { trial: "benchmark" };
const input = { value: "benchmark-input" };
const reply = { value: "ok" };
const frame = JSON.stringify({ event, data: input });

export type {
  Application,
  Cell,
  DiBatch,
  EventBatch,
  EventMix,
  Input,
  Profile,
  RecordBytes,
  Stack,
  Stage,
  Transport,
} from "./types.js";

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

/**
 * DI-only work (plan item 1.0): one operation creates a scope, resolves the
 * registered tokens through the stack's real container surface, and disposes
 * the scope. Singleton identity, scoped-instance isolation and disposal are
 * audited exactly like the published cells; no hooks and no reply exist.
 */
function prepareDI(cell: Cell) {
  const di = cell.di!;
  const providers = Array.from({ length: di.singletons }, (_, id) => ({
    token: Symbol(`benchmark:di:${id}`),
    value: Object.freeze({ id }),
  }));
  const scopedTokens = Array.from({ length: di.scoped }, (_, id) =>
    Symbol(`benchmark:di:scoped:${id}`),
  );
  const byOperation = new Map<string, Map<symbol, unknown>>();
  const owners = new Map<unknown, string>();
  const runs: number[] = [];
  let verifying = true;
  const contextAudit = operationAudit(false);
  return {
    providers,
    scopedTokens,
    contextAudit,
    /** Audit assertions (and audit-only resolutions) run before measurement. */
    get verifying() {
      return verifying;
    },
    /** Singleton identity per resolution; assertions run before measurement only. */
    check(service: unknown, value: unknown) {
      if (verifying) {
        assert.equal(service, value, "Container resolved the wrong singleton");
      }
    },
    /** Scoped instances: never shared across the audited overlapping operations. */
    scoped(id: string, token: symbol, instance: unknown) {
      if (!contextAudit.active) {
        return;
      }
      const mine = byOperation.get(id) ?? new Map<symbol, unknown>();
      const previous = mine.get(token);
      assert(
        previous === undefined || previous === instance,
        "Scoped instance changed within its operation",
      );
      mine.set(token, instance);
      byOperation.set(id, mine);
      const owner = owners.get(instance);
      assert(owner === undefined || owner === id, "Scoped instance leaked across operations");
      owners.set(instance, id);
    },
    count() {
      runs.push(1);
    },
    finishAudit() {
      assert.deepEqual(runs, [1], "Exactly one audited resolution pass must run");
      verifying = false;
    },
  };
}

export type DiWork = ReturnType<typeof prepareDI>;

export const workload = {
  ...dimensions,
  prepare: (cell: Cell): Work | DiWork => (cell.di ? prepareDI(cell) : prepare(cell)),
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
  proto: fileURLToPath(new URL("../../benchmark.proto", import.meta.url)),
  record: { destination: "mock", value: new TextEncoder().encode(frame) },
  /** Batch wire payloads: the frame targets the batch's mid event. */
  frameFor: (key: string) => JSON.stringify({ event: key, data: input }),
  recordFor: (key: string) => ({
    destination: "mock",
    value: new TextEncoder().encode(JSON.stringify({ event: key, data: input })),
  }),
  /** Deterministic N-method proto the gRPC batch client loads. */
  protoText: (count: number) =>
    `syntax = "proto3";\n\npackage benchmark;\n\nservice Dispatch {\n${Array.from(
      { length: count },
      (_, index) => `  rpc M${index} (Input) returns (Output);`,
    ).join(
      "\n",
    )}\n}\n\nmessage Input {\n  string value = 1;\n}\n\nmessage Output {\n  string value = 1;\n}\n`,
  decode: (bytes: Uint8Array) =>
    JSON.parse(decoder.decode(bytes)) as { event: string; data: Input },
};
