import { NodeServices } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { CliInvocation } from "@efkit/cli";
import { Module, UseModule } from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import {
  GraphqlOperation,
  Payload,
  Query,
  Subscription,
  UseGraphql,
  compileGraphqlSchema,
} from "@efkit/graphql";
import { yoga } from "@efkit/graphql-yoga";
import { Effect, Schema, Stream } from "effect";
import { GraphQLObjectType, GraphQLSchema, GraphQLString, buildSchema, print } from "graphql";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSchemaSync, getMetadataStorage } from "type-graphql";
import { expect, it, vi } from "vitest";
import { graphqlSdlGenerator } from "../src/generators/graphql-sdl.js";
import { UseSchemaCli } from "../src/index.js";

it("emits selected TypeGraphQL schema declarations without starting a server", async () => {
  class SchemaResolver {
    hello() {
      return "unused";
    }
    goodbye() {
      return "unused";
    }
  }
  const storage = getMetadataStorage();
  storage.collectResolverClassMetadata({
    target: SchemaResolver,
    getObjectType: () => {
      throw new Error("Not an object resolver");
    },
  });
  for (const name of ["hello", "goodbye"]) {
    storage.collectQueryHandlerMetadata({
      target: SchemaResolver,
      methodName: name,
      schemaName: name,
      getReturnType: () => String,
      returnTypeOptions: {},
      complexity: undefined,
    });
  }
  const schema = (() => {
    try {
      return buildSchemaSync({ resolvers: [SchemaResolver], validate: false });
    } finally {
      storage.clear();
    }
  })();
  const adapter = yoga({ schema, replaceResolvers: true });
  @GraphqlOperation({ kind: "query", name: "hello" })
  class Hello {
    handle() {
      return "hello";
    }
  }
  @GraphqlOperation({ kind: "query", name: "goodbye" })
  class Goodbye {
    handle() {
      return "goodbye";
    }
  }
  @Module()
  @UseGraphql({ adapter, handlers: [Hello] })
  class FirstModule {}
  @Module()
  @UseGraphql({ adapter: adapter.token, handlers: [Goodbye] })
  class SecondModule {}
  @Module()
  @UseModule(FirstModule)
  @UseModule(SecondModule)
  class Root {}
  const graph = inspectModuleGraph(Root, metadata.fork());
  const files = graphqlSdlGenerator.generate(graph, FirstModule);
  expect(files).toHaveLength(1);
  expect(files[0]).toMatchObject({ kind: "text", path: "schema.graphql" });
  if (files[0]?.kind !== "text") {
    throw new Error("Missing GraphQL SDL");
  }
  expect(files[0].content).toContain("hello: String");
  expect(files[0].content).not.toContain("goodbye");
  const out = await mkdtemp(join(tmpdir(), "efkit-graphql-sdl-"));
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  @Module()
  @UseSchemaCli({ root: Root, out })
  class CliApp {}
  try {
    await Effect.runPromise(
      createApplication(CliApp, { app: { logger: { level: "None" } } }).pipe(
        Effect.provideService(CliInvocation, {
          name: "test",
          version: "1.0.0",
          args: ["schema:generate", "--type=graphql", "--module=first", "--format=yaml"],
        }),
        Effect.provide(NodeServices.layer),
      ),
    );
    expect(await readFile(join(out, "first/schema.graphql"), "utf8")).toBe(files[0].content);
  } finally {
    log.mockRestore();
    await rm(out, { recursive: true, force: true });
  }
});

it("rejects unbound Yoga subscriptions in a full export", () => {
  const schema = new GraphQLSchema({
    query: new GraphQLObjectType({ name: "Query", fields: { hello: { type: GraphQLString } } }),
    subscription: new GraphQLObjectType({
      name: "Subscription",
      fields: { updates: { type: GraphQLString } },
    }),
  });

  @GraphqlOperation({ kind: "query", name: "hello" })
  class Hello {
    handle() {
      return "hello";
    }
  }
  @Module()
  @UseGraphql({ adapter: yoga({ schema }), handlers: [Hello] })
  class Root {}
  const graph = inspectModuleGraph(Root, metadata.fork());
  expect(() => graphqlSdlGenerator.generate(graph, undefined)).toThrow(
    'GraphQL subscription "updates" has no registered handler',
  );
});

it("exports the same generated document as runtime without acquiring an HTTP server", () => {
  const model = Schema.Struct({ name: Schema.String }).annotate({ identifier: "User" });
  @Query(model)
  @Payload(model)
  class GetUserResolver {
    handle(): never {
      throw new Error("Not executed");
    }
  }
  @Subscription(model, { name: "users" })
  class UserSubscription {
    handle(): never {
      throw new Error("Not executed");
    }
  }
  @Module()
  @UseGraphql({ adapter: yoga({}), handlers: [GetUserResolver, UserSubscription] })
  class Root {}
  const graph = inspectModuleGraph(Root, metadata.fork());
  const files = graphqlSdlGenerator.generate(graph, undefined);
  expect(files).toEqual([
    {
      kind: "text",
      path: "schema.graphql",
      content: `${print(compileGraphqlSchema([{ owner: Root, handlers: [GetUserResolver, UserSubscription] }], graph.metadata))}\n`,
    },
  ]);
});

const supplied = buildSchema(`
  schema { query: Query, subscription: Updates }
  type Query { first: String, second: String }
  type Updates { changes: String }
`);

@Query(Schema.String, { name: "first" })
class FirstQuery {
  handle(): never {
    throw new Error("Not executed");
  }
}

@Query(Schema.String, { name: "second" })
class SecondQuery {
  handle(): never {
    throw new Error("Not executed");
  }
}

@Subscription(Schema.String, { name: "changes" })
class Changes {
  handle() {
    return Stream.die(new Error("Not executed"));
  }
}

it("projects a supplied subscription root to the selected module", () => {
  const adapter = yoga({ schema: supplied });
  @Module()
  @UseGraphql({ adapter, handlers: [FirstQuery, Changes] })
  class First {}
  @Module()
  @UseGraphql({ adapter: adapter.token, handlers: [SecondQuery] })
  class Second {}
  @Module()
  @UseModule(First)
  @UseModule(Second)
  class Root {}

  const graph = inspectModuleGraph(Root, metadata.fork());
  const exported = (owner?: typeof First) => {
    const file = graphqlSdlGenerator.generate(graph, owner)[0];
    if (file?.kind !== "text") {
      throw new Error("Missing GraphQL SDL");
    }
    return buildSchema(file.content);
  };
  expect(Object.keys(exported().getQueryType()!.getFields())).toEqual(["first", "second"]);
  const first = exported(First);
  expect(Object.keys(first.getQueryType()!.getFields())).toEqual(["first"]);
  expect(Object.keys(first.getSubscriptionType()!.getFields())).toEqual(["changes"]);
  const second = exported(Second);
  expect(Object.keys(second.getQueryType()!.getFields())).toEqual(["second"]);
  expect(second.getSubscriptionType()).toBeUndefined();
});

it.each([undefined, supplied])(
  "rejects subscriptions without adapter capability (%s)",
  (schema) => {
    const adapter = { ...yoga({}), settings: schema === undefined ? {} : { schema } };
    @Module()
    @UseGraphql({ adapter, handlers: [FirstQuery, SecondQuery, Changes] })
    class Root {}
    const graph = inspectModuleGraph(Root, metadata.fork());
    expect(() => graphqlSdlGenerator.generate(graph, undefined)).toThrow(
      "subscriptions are not supported by this adapter",
    );
  },
);

it("filters generated operations by their owner when the adapter is shared", () => {
  const model = Schema.Struct({ name: Schema.String }).annotate({ identifier: "User" });
  @Query(model)
  class FirstResolver {
    handle(): never {
      throw new Error("Not executed");
    }
  }
  @Query(model)
  class SecondResolver {
    handle(): never {
      throw new Error("Not executed");
    }
  }
  const adapter = yoga({});
  @Module()
  @UseGraphql({ adapter, handlers: [] })
  class Listener {}
  @Module()
  @UseModule(Listener)
  @UseGraphql({ adapter: adapter.token, handlers: [FirstResolver] })
  class FirstModule {}
  @Module()
  @UseModule(Listener)
  @UseGraphql({ adapter: adapter.token, handlers: [SecondResolver] })
  class SecondModule {}
  @Module()
  @UseModule(FirstModule)
  @UseModule(SecondModule)
  class Root {}
  const graph = inspectModuleGraph(Root, metadata.fork());
  const file = graphqlSdlGenerator.generate(graph, FirstModule)[0];
  if (file?.kind !== "text") {
    throw new Error("Missing GraphQL SDL");
  }
  expect(file.content).toContain("First: User!");
  expect(file.content).not.toContain("Second:");
  expect(file.content).toContain("type User");
});
