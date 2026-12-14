import type { GeneratedFile } from "@efkit/schema/generators";
import { Module, createToken, serviceKey, UseModule } from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { UseRpc } from "@efkit/rpc";
import { Unary, defineMessage, grpcServer } from "@efkit/rpc-grpc";
import { JsonRpcMethod, jsonRpcServer } from "@efkit/rpc-jsonrpc";
import { Procedure, trpcServer } from "@efkit/rpc-trpc";
import { Operation } from "@efkit/schema";
import {
  grpcProtoGenerator,
  jsonRpcOpenRpcGenerator,
  trpcOpenApiGenerator,
} from "@efkit/schema/generators/rpc";
import { Payload, Response } from "@efkit/schema/grpc";
import { Payload as JsonRpcPayload, Response as JsonRpcResponse } from "@efkit/schema/jsonrpc";
import { Payload as TrpcPayload, Response as TrpcResponse } from "@efkit/schema/trpc";
import { ServerCredentials } from "@grpc/grpc-js";
import { Schema } from "effect";
import { expect, it } from "vitest";

/** The documents a generator wrote, without their file names. */
const documents = (files: readonly GeneratedFile[]) =>
  files.flatMap((file) => (file.kind === "document" ? [file.document] : []));

it("preserves gRPC proto output from declared handlers", () => {
  const Message = defineMessage({
    name: "Message",
    fields: { name: { type: "string", number: 1 } },
  });
  @Unary({ service: "test.Greeter", rpc: "Hello" })
  @Payload(Message)
  @Response(Message)
  class Hello {
    handle() {
      return { name: "Ada" };
    }
  }
  @Module()
  @UseRpc({
    adapter: grpcServer({
      address: "127.0.0.1:0",
      credentials: ServerCredentials.createInsecure(),
    }),
    handlers: [Hello],
  })
  class Root {}
  const graph = inspectModuleGraph(Root, metadata.fork());
  const files = grpcProtoGenerator.generate(graph, undefined);
  expect(files).toMatchObject([
    { kind: "text", path: "test.proto", content: expect.stringContaining("rpc Hello") },
  ]);
});

it("documents tRPC procedures with their operation metadata", () => {
  @Procedure("one", "query")
  @Operation({ summary: "Say one", description: "Returns the input." })
  @TrpcPayload(Schema.String)
  @TrpcResponse(Schema.String)
  class One {
    handle() {
      return "one";
    }
  }
  @Module()
  @UseRpc({ adapter: trpcServer(), handlers: [One] })
  class Root {}
  const graph = inspectModuleGraph(Root, metadata.fork());
  expect(trpcOpenApiGenerator.generate(graph, undefined)).toMatchObject([
    {
      kind: "document",
      document: {
        paths: {
          "/one": {
            get: { operationId: "one", summary: "Say one", description: "Returns the input." },
          },
        },
      },
    },
  ]);
});

it("preserves tRPC documents and groups a shared adapter before filtering by owner", () => {
  const input = Schema.Struct({ name: Schema.String });
  @Procedure("one", "query")
  @TrpcPayload(input)
  @TrpcResponse(input)
  class One {
    handle() {}
  }
  @Procedure("two", "mutation")
  @TrpcPayload(input)
  @TrpcResponse(input)
  class Two {
    handle() {}
  }
  const shared = trpcServer({ basePath: "/api/" });
  @Module()
  @UseRpc({ adapter: shared, handlers: [] })
  class Listener {}
  @Module()
  @UseModule(Listener)
  @UseRpc({ adapter: shared.token, handlers: [One] })
  class First {}
  @Module()
  @UseModule(Listener)
  @UseRpc({ adapter: shared.token, handlers: [Two] })
  class Second {}
  @Module()
  @UseModule(First)
  @UseModule(Second)
  class Root {}
  const graph = inspectModuleGraph(Root, metadata.fork());
  expect(trpcOpenApiGenerator.generate(graph, undefined)).toMatchObject([
    {
      kind: "document",
      path: "trpc.openapi",
      document: { openapi: "3.1.0", paths: { "/api/one": {}, "/api/two": {} } },
    },
  ]);
  expect(trpcOpenApiGenerator.generate(graph, First)).toMatchObject([
    { document: { paths: { "/api/one": {} } } },
  ]);
  const selected = trpcOpenApiGenerator.generate(graph, First)[0];
  if (selected?.kind !== "document") {
    throw new Error("Missing tRPC document");
  }
  expect(selected.document).not.toHaveProperty("paths./api/two");
});

it("names separate tRPC adapter documents in registration order", () => {
  const input = Schema.String;
  @Procedure("one", "query")
  @TrpcPayload(input)
  @TrpcResponse(input)
  class One {
    handle() {
      return "one";
    }
  }
  @Procedure("two", "query")
  @TrpcPayload(input)
  @TrpcResponse(input)
  class Two {
    handle() {
      return "two";
    }
  }
  @Module()
  @UseRpc({ adapter: trpcServer(), handlers: [One] })
  @UseRpc({ adapter: trpcServer(), handlers: [Two] })
  class Root {}
  const graph = inspectModuleGraph(Root, metadata.fork());
  expect(trpcOpenApiGenerator.generate(graph, undefined).map(({ path }) => path)).toEqual([
    "trpc.openapi",
    "trpc.2.openapi",
  ]);
});

it("describes a document whose base path a generator returns without reading anything", () => {
  @Procedure("one", "query")
  @TrpcPayload(Schema.String)
  @TrpcResponse(Schema.String)
  class One {
    handle() {}
  }
  const shared = trpcServer(function* () {
    return { basePath: "/generated/" };
  });
  @Module()
  @UseRpc({ adapter: shared, handlers: [One] })
  class Root {}
  const graph = inspectModuleGraph(Root, metadata.fork());
  expect(trpcOpenApiGenerator.generate(graph, undefined)).toMatchObject([
    { kind: "document", document: { paths: { "/generated/one": {} } } },
  ]);
  // A generator that reads a provider is deferred by inspection and describes no prefix.
  const Settings = createToken<{ readonly path: string }>("settings");
  @Module()
  @UseRpc({
    adapter: trpcServer(function* () {
      return { basePath: (yield* serviceKey(Settings)).path };
    }),
    handlers: [One],
  })
  class Deferred {}
  const deferred = inspectModuleGraph(Deferred, metadata.fork(), [], { deferInjected: true });
  expect(trpcOpenApiGenerator.generate(deferred, undefined)).toMatchObject([
    { kind: "document", document: { paths: { "/one": {} } } },
  ]);
});

it("documents JSON-RPC methods with their parameter structure, operation metadata and server", () => {
  @JsonRpcMethod("user.get")
  @Operation({ summary: "Get a user", description: "Returns one user by id." })
  @JsonRpcPayload(Schema.Struct({ id: Schema.String }))
  @JsonRpcResponse(Schema.Struct({ id: Schema.String }))
  class GetUser {
    handle() {
      return { id: "u1" };
    }
  }
  @JsonRpcMethod("subtract")
  @JsonRpcPayload(Schema.Tuple([Schema.Number, Schema.Number]))
  @JsonRpcResponse(Schema.Number)
  class Subtract {
    handle() {
      return 1;
    }
  }
  @Module()
  @UseRpc({ adapter: jsonRpcServer({ path: "/rpc" }), handlers: [GetUser, Subtract] })
  class Root {}
  const graph = inspectModuleGraph(Root, metadata.fork());
  expect(jsonRpcOpenRpcGenerator.generate(graph, undefined)).toMatchObject([
    {
      kind: "document",
      path: "jsonrpc.openrpc",
      document: {
        openrpc: "1.3.2",
        info: { title: "JSON-RPC", version: "1.0.0" },
        servers: [{ name: "default", url: "/rpc" }],
        methods: [
          {
            name: "user.get",
            paramStructure: "by-name",
            params: [{ name: "id", required: true, schema: { type: "string" } }],
            result: { name: "result", schema: { type: "object" } },
            summary: "Get a user",
            description: "Returns one user by id.",
            "x-effect-params-schema": { type: "object" },
          },
          {
            name: "subtract",
            paramStructure: "by-position",
            params: [{ name: "0" }, { name: "1" }],
          },
        ],
      },
    },
  ]);
});

it("preserves JSON-RPC documents and groups a shared adapter before filtering by owner", () => {
  const input = Schema.Struct({ value: Schema.Number });
  @JsonRpcMethod("one")
  @JsonRpcPayload(input)
  @JsonRpcResponse(input)
  class One {
    handle() {}
  }
  @JsonRpcMethod("two")
  @JsonRpcPayload(input)
  @JsonRpcResponse(input)
  class Two {
    handle() {}
  }
  const shared = jsonRpcServer({ path: "/api/" });
  @Module()
  @UseRpc({ adapter: shared, handlers: [] })
  class Listener {}
  @Module()
  @UseModule(Listener)
  @UseRpc({ adapter: shared.token, handlers: [One] })
  class First {}
  @Module()
  @UseModule(Listener)
  @UseRpc({ adapter: shared.token, handlers: [Two] })
  class Second {}
  @Module()
  @UseModule(First)
  @UseModule(Second)
  class Root {}
  const graph = inspectModuleGraph(Root, metadata.fork());
  expect(documents(jsonRpcOpenRpcGenerator.generate(graph, undefined))).toMatchObject([
    { methods: [{ name: "one" }, { name: "two" }] },
  ]);
  expect(documents(jsonRpcOpenRpcGenerator.generate(graph, First))).toMatchObject([
    { methods: [{ name: "one" }] },
  ]);
  expect(JSON.stringify(documents(jsonRpcOpenRpcGenerator.generate(graph, First)))).not.toContain(
    '"two"',
  );
  // A tRPC document stays a separate generator and a separate file.
  expect(trpcOpenApiGenerator.generate(graph, undefined)).toEqual([]);
});

it("names separate JSON-RPC adapter documents in registration order", () => {
  const input = Schema.Struct({ value: Schema.Number });
  @JsonRpcMethod("one")
  @JsonRpcPayload(input)
  @JsonRpcResponse(input)
  class One {
    handle() {}
  }
  @JsonRpcMethod("two")
  @JsonRpcPayload(input)
  @JsonRpcResponse(input)
  class Two {
    handle() {}
  }
  @Module()
  @UseRpc({ adapter: jsonRpcServer(), handlers: [One] })
  @UseRpc({ adapter: jsonRpcServer(), handlers: [Two] })
  class Root {}
  const graph = inspectModuleGraph(Root, metadata.fork());
  expect(jsonRpcOpenRpcGenerator.generate(graph, undefined).map(({ path }) => path)).toEqual([
    "jsonrpc.openrpc",
    "jsonrpc.2.openrpc",
  ]);
});

it("describes a server for a path a generator returns without reading anything, never for a deferred one", () => {
  @JsonRpcMethod("one")
  @JsonRpcPayload(Schema.Struct({}))
  @JsonRpcResponse(Schema.Void)
  class One {
    handle() {}
  }
  const shared = jsonRpcServer(function* () {
    return { path: "/generated/" };
  });
  @Module()
  @UseRpc({ adapter: shared, handlers: [One] })
  class Root {}
  expect(
    documents(
      jsonRpcOpenRpcGenerator.generate(inspectModuleGraph(Root, metadata.fork()), undefined),
    ),
  ).toMatchObject([{ servers: [{ name: "default", url: "/generated/" }] }]);
  const Settings = createToken<{ readonly path: string }>("settings");
  @Module()
  @UseRpc({
    adapter: jsonRpcServer(function* () {
      return { path: (yield* serviceKey(Settings)).path };
    }),
    handlers: [One],
  })
  class Deferred {}
  const deferred = inspectModuleGraph(Deferred, metadata.fork(), [], { deferInjected: true });
  expect(documents(jsonRpcOpenRpcGenerator.generate(deferred, undefined))).toMatchObject([{}]);
  expect(
    JSON.stringify(documents(jsonRpcOpenRpcGenerator.generate(deferred, undefined))),
  ).not.toContain("servers");
});
