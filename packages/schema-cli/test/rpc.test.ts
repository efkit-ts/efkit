import { Module, createToken, serviceKey, UseModule } from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { UseRpc } from "@efkit/rpc";
import { Unary, defineMessage, grpcServer } from "@efkit/rpc-grpc";
import { Procedure, trpcServer } from "@efkit/rpc-trpc";
import { Operation } from "@efkit/schema";
import { Payload, Response } from "@efkit/schema/grpc";
import { Payload as TrpcPayload, Response as TrpcResponse } from "@efkit/schema/trpc";
import { ServerCredentials } from "@grpc/grpc-js";
import { Schema } from "effect";
import { expect, it } from "vitest";
import { grpcProtoGenerator } from "../src/generators/grpc-proto.js";
import { trpcOpenApiGenerator } from "../src/generators/trpc-open-api.js";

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
