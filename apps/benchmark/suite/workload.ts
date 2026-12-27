import assert from "node:assert/strict";
import type { Cell, Stage } from "./types.js";
import { dimensions } from "./types.js";

const path = "/invoke" as const;
const query = { trial: "benchmark" };
const input = { value: "benchmark-input" };
const reply = { value: "ok" };

export type { Application, Cell } from "./types.js";

function operationAudit() {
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
      assert.equal(parent, undefined, "Unexpected operation scope nesting");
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
  const stages: readonly Stage[] = ["guard", "validate", "result"];
  const handlers = { Bare: 0, Middleware: 48 }[cell.profile];
  const count = handlers / stages.length;
  const hooks = stages.flatMap((stage) =>
    Array.from({ length: count }, (_, index) => ({ stage, name: `${stage}:${index}` })),
  );
  const audit: string[] = [];
  let verifying = true;
  return {
    hooks,
    contextAudit: operationAudit(),
    hit(name: string) {
      if (verifying) {
        audit.push(name);
      }
    },
    handle(value: unknown) {
      if (verifying) {
        assert.deepEqual(value, cell.profile === "Bare" ? undefined : input);
        audit.push("handler");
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
  ...dimensions,
  prepare,
  host: "127.0.0.1",
  path,
  query,
  httpTarget: `${path}?trial=${query.trial}`,
  httpBodyLimit: 1024 * 1024,
  input,
  reply,
  httpBody: JSON.stringify(input),
};
