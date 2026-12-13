import { Module } from "@efkit/core";
import { GraphqlOperation, UseGraphql } from "@efkit/graphql";
import { apollo } from "@efkit/graphql-apollo";
import { Effect, Layer } from "effect";
import { GraphQLObjectType, GraphQLSchema, GraphQLString } from "graphql";
import { Server } from "node:http";
import { expect, it } from "vitest";
import { yoga } from "../src/index.js";
import { runApplication } from "./run-application.js";

it.each([
  ["Yoga", (schema: GraphQLSchema) => yoga({ schema })],
  ["Apollo", (schema: GraphQLSchema) => apollo({ schema })],
])("%s does not expose handler error details to clients", async (_name, adapter) => {
  const schema = new GraphQLSchema({
    query: new GraphQLObjectType({ name: "Query", fields: { fail: { type: GraphQLString } } }),
  });
  const server = new Server();
  @GraphqlOperation({ kind: "query", name: "fail" })
  class Fail {
    handle() {
      throw new Error("private failure");
    }
  }
  @Module()
  @UseGraphql({ adapter: adapter(schema), handlers: [Fail] })
  class Root {}
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const services = yield* Layer.build(NodeHttpServer.layer(() => server, { port: 0 }));
        yield* runApplication(
          Root,
          Effect.gen(function* () {
            const address = server.address();
            if (!address || typeof address === "string") {
              throw new Error("Expected TCP address");
            }
            yield* Effect.promise(async () => {
              const response = await fetch(`http://127.0.0.1:${address.port}/graphql`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ query: "{ fail }" }),
              });
              const result: unknown = await response.json();
              expect(result).toHaveProperty("errors");
              expect(JSON.stringify(result)).not.toContain("private failure");
            });
          }),
          { app: { logger: { level: "None" } } },
        ).pipe(Effect.provideContext(services));
      }),
    ),
  );
});
import { NodeHttpServer } from "@effect/platform-node";
