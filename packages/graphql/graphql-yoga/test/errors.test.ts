import { Module } from "@efkit/core";
import { GraphqlOperation, UseGraphql } from "@efkit/graphql";
import { apollo } from "@efkit/graphql-apollo";
import { Context, Effect, Layer } from "effect";
import { HttpServer } from "effect/http";
import { GraphQLObjectType, GraphQLSchema, GraphQLString } from "graphql";
import { expect, it } from "vitest";
import { httpHost } from "#test-platform";
import { yoga } from "../src/index.js";
import { runApplication } from "./run-application.js";

it.each([
  ["Yoga", (schema: GraphQLSchema) => yoga({ schema })],
  ["Apollo", (schema: GraphQLSchema) => apollo({ schema })],
])("%s does not expose handler error details to clients", async (_name, adapter) => {
  const schema = new GraphQLSchema({
    query: new GraphQLObjectType({ name: "Query", fields: { fail: { type: GraphQLString } } }),
  });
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
        const services = yield* Layer.build(httpHost());
        const origin = HttpServer.formatAddress(
          Context.get(services, HttpServer.HttpServer).address,
        );
        yield* runApplication(
          Root,
          Effect.gen(function* () {
            yield* Effect.promise(async () => {
              const response = await fetch(`${origin}/graphql`, {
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
