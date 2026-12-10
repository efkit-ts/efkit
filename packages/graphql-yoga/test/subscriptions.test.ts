import type { ModuleClass } from "@efkit/core/contracts";
import type { EventErrorContext } from "@efkit/events";
import type { GraphqlContext } from "@efkit/graphql";
import { Module, UseModule } from "@efkit/core";
import { Middleware, OnError, OnStage, UseEvents } from "@efkit/events";
import {
  GraphqlOperation,
  Payload,
  Query,
  Response,
  Subscription,
  UseGraphql,
} from "@efkit/graphql";
import { apollo } from "@efkit/graphql-apollo";
import { RpcLifecycle } from "@efkit/rpc";
import { Deferred, Effect, Schema, Scope, Stream } from "effect";
import { HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import { buildSchema, GraphQLError } from "graphql";
import { expect, it, vi } from "vitest";
import { yoga } from "../src/index.js";
import { readSse } from "./read-sse.js";
import { runApplication } from "./run-application.js";
import { subscriptionRequest } from "./subscription-request.js";

type HttpApp = Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  unknown,
  HttpServerRequest.HttpServerRequest | Scope.Scope
>;

function withHttp(root: ModuleClass, test: (app: HttpApp) => Effect.Effect<unknown, unknown>) {
  return Effect.gen(function* () {
    const served = yield* Deferred.make<HttpApp>();
    const server = HttpServer.make({
      address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3000),
      serve: (app) => Deferred.succeed(served, app).pipe(Effect.asVoid),
    });
    yield* runApplication(root, Deferred.await(served).pipe(Effect.flatMap(test)), {
      app: { logger: { level: "None" } },
    }).pipe(Effect.provideService(HttpServer.HttpServer, server));
  }).pipe(Effect.timeout("5 seconds"));
}

const doc = 'subscription { updates: ticks(input: {start: "41"}) { n: count } }';
const send = (app: HttpApp, init = subscriptionRequest(doc)) =>
  app.pipe(
    Effect.provideService(
      HttpServerRequest.HttpServerRequest,
      HttpServerRequest.fromWeb(new Request("http://localhost/graphql", init)),
    ),
    Effect.map(HttpServerResponse.toWeb),
  );

@Query(Schema.String, { name: "ready" })
class Ready {
  handle() {
    return "ready";
  }
}

@GraphqlOperation({ kind: "mutation", name: "save" })
@Response(Schema.String)
class Save {
  handle() {
    return "saved";
  }
}

const Input = Schema.Struct({ start: Schema.FiniteFromString }).annotate({ identifier: "Tick" });
const Tick = Schema.Struct({ count: Schema.FiniteFromString }).annotate({ identifier: "Tick" });

it("authorizes and decodes once, closes the opener, then projects lazy encoded items", async () => {
  const stages: string[] = [];
  const second = Deferred.makeUnsafe<void>();
  let deny = true;
  @Middleware()
  class Stages {
    @OnStage(RpcLifecycle, "guard")
    guard() {
      stages.push("guard");
      if (deny) {
        throw new GraphQLError("private denial", { extensions: { detail: "private" } });
      }
    }

    @OnStage(RpcLifecycle, "result")
    result(context: GraphqlContext) {
      expect(Stream.isStream(context.result)).toBe(true);
      stages.push("result");
    }
  }
  @Subscription(Tick, { name: "ticks" })
  @Payload(Input)
  class Ticks {
    *handle({ payload }: GraphqlContext<typeof Input.Type>) {
      yield* Effect.acquireRelease(
        Effect.sync(() => stages.push("open")),
        () => Effect.sync(() => stages.push("opener released")),
      );
      return Stream.fromEffect(
        Effect.acquireRelease(
          Effect.sync(() => {
            expect(stages.at(-1)).toBe("opener released");
            stages.push("source acquired");
            return { count: payload.start };
          }),
          () => Effect.sync(() => stages.push("source released")),
        ),
      )
        .pipe(
          Stream.concat(
            Stream.fromEffect(Deferred.await(second).pipe(Effect.as({ count: payload.start + 1 }))),
          ),
        )
        .pipe(Stream.scoped);
    }
  }
  const adapter = yoga({});
  @Module()
  @UseGraphql({ adapter, handlers: [Ready, Save] })
  class Unary {}
  @Module()
  @UseModule(Unary)
  @UseGraphql({ adapter: adapter.token, handlers: [Ticks], middleware: [Stages] })
  class Root {}

  await Effect.runPromise(
    withHttp(Root, (app) =>
      Effect.scoped(
        Effect.gen(function* () {
          for (const query of [doc, doc.replace("41", "bad")]) {
            const sse = readSse(yield* send(app, subscriptionRequest(query)));
            const frame = yield* Effect.promise(sse.next);
            expect(frame).toMatchObject({ event: "next", data: { errors: expect.any(Array) } });
            expect(JSON.stringify(frame)).not.toContain("private");
            expect(yield* Effect.promise(sse.next)).toEqual({ event: "complete", data: undefined });
            deny = false;
          }
          expect(stages).toEqual(["guard", "guard"]);
          const unsupported = yield* send(app, {
            ...subscriptionRequest(doc),
            headers: { "content-type": "application/json", accept: "multipart/mixed" },
          });
          expect(unsupported.status).toBe(406);
          expect(stages).not.toContain("source acquired");

          const response = yield* send(app);
          expect(response.headers.get("content-type")).toContain("text/event-stream");
          const sse = readSse(response);
          expect(yield* Effect.promise(sse.next)).toEqual({
            event: "next",
            data: { data: { updates: { n: "41" } } },
          });
          expect(stages.at(-1)).toBe("source acquired");
          yield* Deferred.succeed(second, undefined);
          expect(yield* Effect.promise(sse.next)).toEqual({
            event: "next",
            data: { data: { updates: { n: "42" } } },
          });
          expect(yield* Effect.promise(sse.next)).toEqual({ event: "complete", data: undefined });
          expect(yield* Effect.promise(sse.next)).toBeUndefined();
          expect(stages.slice(-5)).toEqual([
            "open",
            "result",
            "opener released",
            "source acquired",
            "source released",
          ]);

          for (const [query, data] of [
            ["{ ready }", { ready: "ready" }],
            ["mutation { save }", { save: "saved" }],
          ] as const) {
            const unary = yield* send(app, {
              ...subscriptionRequest(query),
              headers: { "content-type": "application/json", accept: "application/json" },
            });
            expect(unary.headers.get("content-type")).toContain("application/json");
            expect(yield* Effect.promise(() => unary.json() as Promise<unknown>)).toEqual({ data });
          }
        }),
      ),
    ),
  );
});

it.each(["encoding", "producer"] as const)(
  "reports a terminal %s failure once and masks it on the wire",
  async (kind) => {
    const original = new GraphQLError("private producer data", {
      extensions: { detail: "private" },
    });
    const invalid = { count: Number.NaN };
    const reports: unknown[] = [];
    const released = vi.fn();
    @OnError(Error)
    class LocalReport {
      handle(context: EventErrorContext) {
        expect(released).toHaveBeenCalledTimes(1);
        expect(context.event.type).toMatch(/^com\.[a-z_-]+\.graphql\./);
        expect(context.module).toBe(Owner);
        reports.push(context.input);
      }
    }
    @Subscription(Tick, { name: "ticks" })
    @Payload(Input)
    class Ticks {
      handle() {
        const failure =
          kind === "encoding" ? Stream.make(invalid, { count: 43 }) : Stream.fail(original);
        return Stream.fromEffect(
          Effect.acquireRelease(Effect.succeed({ count: 41 }), () => Effect.sync(released)),
        ).pipe(Stream.concat(failure), Stream.scoped);
      }
    }
    @Module()
    @UseEvents({ errorHandlers: [LocalReport] })
    @UseGraphql({ adapter: yoga({}), handlers: [Ready, Ticks] })
    class Owner {}
    @Module()
    @UseModule(Owner)
    class Root {}
    await Effect.runPromise(
      withHttp(Root, (app) =>
        Effect.scoped(
          Effect.gen(function* () {
            const sse = readSse(yield* send(app));
            expect(yield* Effect.promise(sse.next)).toEqual({
              event: "next",
              data: { data: { updates: { n: "41" } } },
            });
            expect(yield* Effect.promise(sse.next)).toEqual({
              event: "next",
              data: {
                errors: [
                  {
                    message: "Unexpected error.",
                    locations: [{ line: 1, column: 1 }],
                    extensions: { code: "INTERNAL_SERVER_ERROR" },
                  },
                ],
              },
            });
            expect(yield* Effect.promise(sse.next)).toEqual({ event: "complete", data: undefined });
            expect(yield* Effect.promise(sse.next)).toBeUndefined();
          }),
        ),
      ),
    );
    expect(reports).toHaveLength(1);
    if (kind === "producer") {
      expect(reports[0]).toBe(original);
    } else {
      expect(Schema.isSchemaError(reports[0])).toBe(true);
    }
  },
);

it("interrupts a blocked Effect pull on body cancellation without closing the request scope", async () => {
  const pulling = Deferred.makeUnsafe<void>();
  const interrupted = Deferred.makeUnsafe<void>();
  const finalized = Deferred.makeUnsafe<void>();
  const release = vi.fn(() => Deferred.succeed(finalized, undefined));
  @Subscription(Schema.String, { name: "wait" })
  class Wait {
    handle() {
      return Stream.fromEffect(Effect.acquireRelease(Effect.succeed("first"), release)).pipe(
        Stream.concat(
          Stream.fromEffect(
            Deferred.succeed(pulling, undefined).pipe(
              Effect.andThen(Effect.never),
              Effect.onInterrupt(() => Deferred.succeed(interrupted, undefined)),
            ),
          ),
        ),
        Stream.scoped,
      );
    }
  }
  @Module()
  @UseGraphql({ adapter: yoga({}), handlers: [Ready, Wait] })
  class Root {}
  await Effect.runPromise(
    withHttp(Root, (app) =>
      Effect.scoped(
        Effect.gen(function* () {
          const sse = readSse(yield* send(app, subscriptionRequest("subscription { wait }")));
          expect(yield* Effect.promise(sse.next)).toEqual({
            event: "next",
            data: { data: { wait: "first" } },
          });
          const pending = sse.next();
          yield* Deferred.await(pulling).pipe(Effect.timeout("2 seconds"));
          yield* Effect.promise(sse.cancel);
          expect(yield* Effect.promise(() => pending)).toBeUndefined();
          yield* Deferred.await(interrupted).pipe(Effect.timeout("2 seconds"));
          yield* Deferred.await(finalized).pipe(Effect.timeout("2 seconds"));
          expect(release).toHaveBeenCalledTimes(1);
        }),
      ),
    ),
  );
});

it.each(["subscribe", "resolve"] as const)(
  "requires consent to replace a supplied %s",
  async (hook) => {
    const schema = buildSchema(
      "schema { query: Query, subscription: Updates } type Query { ready: String } type Updates { changes: String }",
    );
    const field = schema.getSubscriptionType()!.getFields()["changes"]!;
    const supplied = vi.fn(() => "external");
    field[hook] = supplied;
    const opened = vi.fn(() => Stream.make("efkit"));
    @Subscription(Schema.String, { name: "changes" })
    class Changes {
      handle() {
        return opened();
      }
    }
    @Module()
    @UseGraphql({ adapter: yoga({ schema }), handlers: [Ready, Changes] })
    class Denied {}
    await expectStartupFailure(Denied, "set replaceResolvers");
    @Module()
    @UseGraphql({ adapter: yoga({ schema, replaceResolvers: true }), handlers: [Ready, Changes] })
    class Allowed {}
    await Effect.runPromise(
      withHttp(Allowed, (app) =>
        Effect.scoped(
          Effect.gen(function* () {
            const sse = readSse(
              yield* send(app, subscriptionRequest("subscription { alias: changes }")),
            );
            expect(yield* Effect.promise(sse.next)).toEqual({
              event: "next",
              data: { data: { alias: "efkit" } },
            });
            expect(yield* Effect.promise(sse.next)).toEqual({ event: "complete", data: undefined });
          }),
        ),
      ),
    );
    expect(opened).toHaveBeenCalledTimes(1);
    expect(supplied).not.toHaveBeenCalled();
  },
);

it("rejects subscription registrations on Apollo and requires an item schema for supplied Yoga schemas", async () => {
  @Subscription(Schema.String, { name: "changes" })
  class Changes {
    handle() {
      return Stream.make("efkit");
    }
  }
  @Module()
  @UseGraphql({ adapter: apollo({}), handlers: [Ready, Changes] })
  class Apollo {}
  await expectStartupFailure(Apollo, "subscriptions are not supported");
  @GraphqlOperation({ kind: "subscription", name: "changes" })
  class MissingModel {
    handle() {
      return Stream.make("missing model");
    }
  }
  const schema = buildSchema("type Query { ready: String } type Subscription { changes: String }");
  @Module()
  @UseGraphql({ adapter: yoga({ schema }), handlers: [Ready, MissingModel] })
  class Yoga {}
  await expectStartupFailure(Yoga, "must declare a GraphQL response schema");
});

it("rejects a supplied schema that reuses its subscription root as its query root", async () => {
  const schema = buildSchema(
    "schema { query: Root, subscription: Root } type Root { ready: String }",
  );
  @Subscription(Schema.String, { name: "ready" })
  class Changes {
    handle() {
      return Stream.make("efkit");
    }
  }
  @Module()
  @UseGraphql({ adapter: yoga({ schema }), handlers: [Ready, Changes] })
  class Root {}
  await expectStartupFailure(Root, "require a distinct root object");
});

it("completes without an error frame when the source interrupts itself", async () => {
  @Subscription(Schema.String, { name: "stop" })
  class Stop {
    handle() {
      return Stream.fromEffect(Effect.interrupt);
    }
  }
  @Module()
  @UseGraphql({ adapter: yoga({}), handlers: [Ready, Stop] })
  class Root {}
  await Effect.runPromise(
    withHttp(Root, (app) =>
      Effect.scoped(
        Effect.gen(function* () {
          const sse = readSse(yield* send(app, subscriptionRequest("subscription { stop }")));
          expect(yield* Effect.promise(sse.next)).toEqual({ event: "complete", data: undefined });
          expect(yield* Effect.promise(sse.next)).toBeUndefined();
        }),
      ),
    ),
  );
});

async function expectStartupFailure(root: ModuleClass, message: string) {
  const started = vi.fn(() => Effect.void);
  try {
    await Effect.runPromise(withHttp(root, started));
    expect.unreachable("Expected startup to fail");
  } catch (error) {
    const startup: unknown = error instanceof AggregateError ? error.errors[0] : error;
    expect(startup).toBeInstanceOf(TypeError);
    expect((startup as Error).message).toContain(message);
    expect(started).not.toHaveBeenCalled();
  }
}
