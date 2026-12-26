import type { Context, MiddlewareHandler } from "hono";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { contextStorage, getContext } from "hono/context-storage";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Application, Cell, Work } from "./workload.js";
import { eventBatches } from "./event-batch.js";
import { workload } from "./workload.js";

type Operation = {
  id: string;
  timestamp: number;
  store: Map<symbol, unknown>;
  resources: DisposableStack;
  query: Record<string, string | undefined>;
};

type HonoEnv = {
  Variables: {
    operation: Operation;
  };
};

type BunServer = {
  port: number;
  stop(closeActiveConnections?: boolean): void;
};

type BunServe = (options: {
  hostname: string;
  port: number;
  fetch: (request: Request) => Response | Promise<Response>;
  idleTimeout?: number;
}) => BunServer;

const scope: MiddlewareHandler<HonoEnv> = async (c, next) => {
  const operation: Operation = {
    id: randomUUID(),
    timestamp: Date.now(),
    store: new Map(),
    resources: new DisposableStack(),
    query: c.req.query(),
  };
  c.set("operation", operation);
  try {
    await next();
  } finally {
    operation.resources.dispose();
  }
};

function respond(work: Work, c: Context<HonoEnv>, body: unknown) {
  const response = work.handle(body);
  if (!work.contextAudit.active) {
    return c.json(response, 200);
  }
  const operation = getContext<HonoEnv>().get("operation");
  assert.equal(operation, c.get("operation"), "Hono handler has no operation scope");
  assert.equal(operation.query.trial, workload.query.trial);
  operation.resources.defer(() => work.contextAudit.release(operation.id));
  return work.contextAudit.arrive(operation.id, operation.store).then(() => {
    assert.equal(
      getContext<HonoEnv>().get("operation"),
      operation,
      "Hono lost operation context after await",
    );
    return c.json(response, 200);
  });
}

function hooks(work: Work): MiddlewareHandler<HonoEnv>[] {
  const pre = work.hooks
    .filter(({ stage }) => stage !== "result")
    .map(({ name }): MiddlewareHandler<HonoEnv> => {
      return async (_c, next) => {
        work.hit(name);
        await next();
      };
    });
  const post = work.hooks
    .filter(({ stage }) => stage === "result")
    .toReversed()
    .map(({ name }): MiddlewareHandler<HonoEnv> => {
      return async (_c, next) => {
        await next();
        work.hit(name);
      };
    });
  return [...pre, ...post];
}

function mainRoute(app: Hono<HonoEnv>, cell: Cell, work: Work) {
  if (cell.profile !== "Bare") {
    app.use(
      workload.path,
      bodyLimit({
        maxSize: workload.httpBodyLimit,
        onError: (c) => c.text("Payload Too Large", 413),
      }),
    );
  }
  for (const hook of hooks(work)) {
    app.use(workload.path, hook);
  }
  app.post(workload.path, async (c) => {
    let body: unknown;
    if (cell.profile !== "Bare") {
      try {
        body = await c.req.json();
      } catch {
        return c.text("Bad Request", 400);
      }
    }
    return respond(work, c, body);
  });
}

function batchRoutes(app: Hono<HonoEnv>, cell: Cell, work: Work) {
  const { name } = eventBatches.names(cell.events!);
  for (let index = 0; index < cell.events!.count; index += 1) {
    app.post(name(index), (c) => respond(work, c, undefined));
  }
}

export async function startHono(cell: Cell, work: Work): Promise<Application> {
  const app = new Hono<HonoEnv>();
  app.use("*", contextStorage());
  app.use("*", scope);
  if (cell.events) {
    batchRoutes(app, cell, work);
  } else {
    mainRoute(app, cell, work);
  }
  const serve = (globalThis as unknown as { Bun: { serve: BunServe } }).Bun.serve;
  const server = serve({
    hostname: workload.host,
    port: 0,
    fetch: app.fetch,
    idleTimeout: 0,
  });
  return {
    port: server.port,
    close: async () => {
      server.stop(true);
    },
  };
}
