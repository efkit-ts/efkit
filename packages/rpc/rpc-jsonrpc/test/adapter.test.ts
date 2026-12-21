import type { ModuleClass } from "@efkit/core/contracts";
import type { EventContext, HandlerClass } from "@efkit/events";
import type { JSONSchemaObject } from "@json-schema-tools/meta-schema";
import type { OpenrpcDocument } from "@open-rpc/meta-schema";
import { createToken, Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { eventName, EventModule } from "@efkit/events";
import { UseRpc } from "@efkit/rpc";
import Ajv2020 from "ajv/dist/2020.js";
import { Context, Deferred, Effect, Schema } from "effect";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import {
  JsonRpcMethod,
  jsonRpcMethods,
  jsonRpcOpenRpc,
  jsonRpcServer,
  UseJsonRpc,
} from "../src/index.js";
import { schema } from "./support/schema.js";
import { withJsonRpc } from "./support/serve.js";
import { declareSum } from "./support/sum.js";
import { wire } from "./support/wire.js";

const { call, result } = wire;

/** The rejection and every cause below it, so a wrapped startup failure can be matched. */
async function failure(promise: Promise<unknown>): Promise<string> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  const pending: unknown[] = [caught];
  const text: string[] = [];
  for (let error = pending.pop(); error !== undefined; error = pending.pop()) {
    text.push(error instanceof Error ? `${error.name}: ${error.message}` : "");
    pending.push(
      (error as Error).cause,
      ...(Array.isArray((error as AggregateError).errors) ? (error as AggregateError).errors : []),
    );
  }
  return text.join(" | ");
}

describe("JSON-RPC adapter", () => {
  it("answers rpc.discover with a document that validates against the OpenRPC meta-schema", async () => {
    const User = Schema.Struct({ id: Schema.String, name: Schema.String });
    const operation = { summary: "Get a user", description: "Returns one user by id." };
    @JsonRpcMethod("user.get")
    @schema.Operation(operation)
    @schema.Payload(Schema.Struct({ id: Schema.String }))
    @schema.Response(User)
    class GetUser {
      handle() {
        return { id: "u1", name: "Ada" };
      }
    }
    @JsonRpcMethod("user.add")
    @schema.Payload(Schema.Struct({ name: Schema.String }))
    @schema.Response(User)
    class AddUser {
      handle(context: EventContext<unknown, { name: string }>) {
        return { id: "u2", name: context.payload!.name };
      }
    }
    @Module()
    @UseJsonRpc({ handlers: [GetUser, AddUser] }, { path: "/rpc" })
    class Root {}
    const graph = inspectModuleGraph(Root, metadata.fork());
    await withJsonRpc(Root, async (send) => {
      const { body } = await send("/rpc", { body: call("rpc.discover", undefined, 1) });
      const document = JSON.parse(body).result;
      expect(document).toMatchObject({
        openrpc: "1.3.2",
        info: { title: "JSON-RPC", version: "1.0.0" },
        servers: [{ name: "default", url: "/rpc" }],
        methods: [
          {
            name: "user.get",
            paramStructure: "by-name",
            params: [{ name: "id", required: true, schema: { type: "string" } }],
            summary: "Get a user",
            description: "Returns one user by id.",
            "x-effect-params-schema": { type: "object" },
          },
          { name: "user.add", params: [{ name: "name", required: true }] },
        ],
      });
      // The generator and the adapter build the document from the same functions.
      expect(document).toEqual(
        JSON.parse(
          JSON.stringify(
            jsonRpcOpenRpc(
              jsonRpcMethods([{ owner: Root, handlers: [GetUser, AddUser] }], graph.metadata),
              new Map([
                [GetUser, operation],
                [AddUser, undefined],
              ]),
              "/rpc",
            ),
          ),
        ),
      );
      // Both packages ship CommonJS values beside type-only declarations.
      const require = createRequire(import.meta.url);
      const jsonSchema = require("@json-schema-tools/meta-schema") as {
        jsonSchema: JSONSchemaObject;
      };
      const openrpcDocument = require("@open-rpc/meta-schema") as {
        openrpcDocument: OpenrpcDocument;
      };
      const ajv = new Ajv2020({ strict: false, validateFormats: false });
      ajv.addMetaSchema(jsonSchema.jsonSchema);
      // The meta-schema references the JSON Schema meta-schema without its trailing slash.
      ajv.addSchema({ ...jsonSchema.jsonSchema, $id: "https://meta.json-schema.tools" });
      const validate = ajv.compile(openrpcDocument.openrpcDocument);
      expect(validate(document), JSON.stringify(validate.errors)).toBe(true);
    });
  });

  it("serves several modules through one shared adapter, each handler in its owner's scope", async () => {
    class Welcome extends Context.Service<Welcome, { readonly greet: (name: string) => string }>()(
      "test/Welcome",
    ) {}
    class Parting extends Context.Service<Parting, { readonly greet: (name: string) => string }>()(
      "test/Parting",
    ) {}
    const Input = Schema.Struct({ name: Schema.String });
    @JsonRpcMethod("hello")
    @schema.Payload(Input)
    @schema.Response(Schema.String)
    class Hello {
      handle(context: EventContext<unknown, { name: string }>) {
        return Effect.map(Welcome, ({ greet }) => greet(context.payload!.name));
      }
    }
    @JsonRpcMethod("goodbye")
    @schema.Payload(Input)
    @schema.Response(Schema.String)
    class Goodbye {
      handle(context: EventContext<unknown, { name: string }>) {
        return Effect.map(Parting, ({ greet }) => greet(context.payload!.name));
      }
    }
    const shared = jsonRpcServer({ path: "/rpc" });
    @Module()
    @UseRpc({ adapter: shared, handlers: [] })
    class Listener {}
    @Module()
    @UseModule(Listener)
    @UseLayer({ token: Welcome, use: { greet: (name: string) => `Hello ${name}` } })
    @UseRpc({ adapter: shared.token, handlers: [Hello] })
    class English {}
    @Module()
    @UseModule(Listener)
    @UseLayer({ token: Parting, use: { greet: (name: string) => `Goodbye ${name}` } })
    @UseRpc({ adapter: shared.token, handlers: [Goodbye] })
    class Farewell {}
    @Module()
    @UseModule(English)
    @UseModule(Farewell)
    class Root {}
    await withJsonRpc(Root, async (send) => {
      const answers = await Promise.all(
        ["hello", "goodbye"].map((method) =>
          send("/rpc", { body: call(method, { name: "Ada" }, method) }),
        ),
      );
      expect(answers.map(({ body }) => JSON.parse(body))).toEqual([
        result("Hello Ada", "hello"),
        result("Goodbye Ada", "goodbye"),
      ]);
      const { body } = await send("/rpc", { body: call("rpc.discover", undefined, 1) });
      expect(
        JSON.parse(body).result.methods.map((method: { name: string }) => method.name),
      ).toEqual(["hello", "goodbye"]);
    });
  });

  it("aborts a running call when its HTTP request aborts and when the adapter closes", async () => {
    /** A module whose one method never completes and counts its interruptions. */
    const waiting = () => {
      const started = Deferred.makeUnsafe<void>();
      const state = { interrupted: 0, pending: Promise.resolve<unknown>(undefined) };
      @JsonRpcMethod("wait")
      @schema.Payload(Schema.Struct({}))
      @schema.Response(Schema.Void)
      class Wait {
        handle() {
          return Deferred.succeed(started, undefined).pipe(
            Effect.andThen(Effect.never),
            Effect.onInterrupt(() =>
              Effect.sync(() => {
                state.interrupted++;
              }),
            ),
          );
        }
      }
      @Module()
      @UseJsonRpc({ handlers: [Wait] })
      class Root {}
      return { started, state, Root };
    };
    const body = call("wait", {});
    const aborted = waiting();
    await withJsonRpc(aborted.Root, async (send) => {
      const controller = new AbortController();
      const pending = send("/", { body, signal: controller.signal }).catch(() => undefined);
      await Effect.runPromise(Deferred.await(aborted.started));
      controller.abort();
      await pending;
    });
    expect(aborted.state.interrupted).toBe(1);
    const closed = waiting();
    await withJsonRpc(closed.Root, async (send) => {
      closed.state.pending = send("/", { body }).catch(() => undefined);
      await Effect.runPromise(Deferred.await(closed.started));
    });
    await closed.state.pending;
    expect(closed.state.interrupted).toBe(1);
  });

  it("mounts the declared path, answers 405 to any method but POST and 404 outside it", async () => {
    @Module()
    @UseJsonRpc({ handlers: [declareSum()] }, { path: "/rpc/" })
    class Root {}
    await withJsonRpc(Root, async (send) => {
      expect(JSON.parse((await send("/rpc/", { body: call("sum", [1], 1) })).body)).toEqual(
        result(1, 1),
      );
      for (const method of ["GET", "PUT", "DELETE"]) {
        const { status, headers } = await send("/rpc/", { method });
        expect(status, method).toBe(405);
        expect(headers.get("allow")).toBe("POST");
      }
      expect((await send("/rpc/other", { body: call("sum", [1], 1) })).status).toBe(404);
      expect((await send("/", { body: call("sum", [1], 1) })).status).toBe(404);
    });
  });

  it("reads the path from a provider at bootstrap and answers 404 outside it", async () => {
    const Prefix = createToken<{ readonly path: string }>("jsonrpc-prefix");
    @Module()
    @UseLayer(Prefix, { path: "/api" })
    @UseJsonRpc({ handlers: [declareSum()] }, function* () {
      return { path: (yield* serviceKey(Prefix)).path };
    })
    class Root {}
    await withJsonRpc(Root, async (send) => {
      const body = call("sum", [2], 1);
      expect(JSON.parse((await send("/api", { body })).body)).toEqual(result(2, 1));
      for (const path of ["/api/other", "/", "/other"]) {
        expect((await send(path, { body })).status, path).toBe(404);
      }
      expect((await send("/api", { method: "GET" })).status).toBe(405);
    });
  });

  it("rejects invalid declarations and options", async () => {
    for (const name of ["", "rpc.discover", "has space", "a{b}", "a:b"]) {
      expect(() => JsonRpcMethod(name as string), name).toThrow(TypeError);
    }
    const Pair = Schema.Tuple([Schema.Number, Schema.Number]);
    /** A handler class declaring `user.subtract`; each call makes another class with the same name. */
    const declareSubtract = () => {
      @JsonRpcMethod("user.subtract")
      @schema.Payload(Pair)
      @schema.Response(Schema.Number)
      class Subtract {
        handle() {
          return 0;
        }
      }
      return Subtract;
    };
    const Subtract = declareSubtract();
    @Module()
    @UseJsonRpc({ handlers: [Subtract] })
    class Root {}
    const reader = metadata.fork();
    inspectModuleGraph(Root, reader);
    expect(eventName(EventModule.getEvent(Subtract, reader)!)).toBe("jsonrpc:user.subtract");

    /** A module that serves `handler` on a fresh adapter. */
    const serving = (handler: HandlerClass) => {
      @Module()
      @UseJsonRpc({ handlers: [handler] })
      class Served {}
      return Served;
    };
    const startupFailure = (root: ModuleClass) =>
      failure(withJsonRpc(root, () => Promise.resolve()));
    const shared = jsonRpcServer();
    @Module()
    @UseRpc({ adapter: shared, handlers: [Subtract] })
    class First {}
    @Module()
    @UseRpc({ adapter: shared.token, handlers: [declareSubtract()] })
    class Second {}
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Twice {}
    expect(await startupFailure(Twice)).toContain("Duplicate JSON-RPC method user.subtract");

    @JsonRpcMethod("plain")
    @schema.Response(Schema.String)
    class NoPayload {
      handle() {}
    }
    expect(await startupFailure(serving(NoPayload))).toContain(
      "NoPayload must be a registered JSON-RPC handler with @JsonRpcMethod, @Payload and @Response",
    );
    @JsonRpcMethod("scalar")
    @schema.Payload(Schema.String)
    @schema.Response(Schema.String)
    class Scalar {
      handle() {}
    }
    expect(await startupFailure(serving(Scalar))).toContain(
      'OpenRpc: method "scalar": payload must be an object or array of parameters',
    );

    const Prefix = createToken<{ readonly path: string }>("jsonrpc-prefix");
    expect(jsonRpcServer({ path: "/rpc" }).settings).toEqual({ path: "/rpc" });
    expect(jsonRpcServer().settings).toBeUndefined();
    expect(
      jsonRpcServer(function* () {
        return { path: "/static/" };
      }).settings,
    ).toEqual({ path: "/static/" });
    expect(
      jsonRpcServer(function* () {
        return { path: (yield* serviceKey(Prefix)).path };
      }).settings,
    ).toBeUndefined();
    expect(() => jsonRpcServer({ path: "relative" })).toThrow(
      "JSON-RPC path must be an absolute path",
    );
    expect(() => jsonRpcServer({ path: "/rpc?x" })).toThrow(TypeError);
    // @ts-expect-error HTTP connections cannot be arbitrary objects.
    expect(() => jsonRpcServer({ connection: {} })).toThrow("uses the application's HTTP server");
  });
});
