import { Module } from "@efkit/core";
import { GraphqlOperation, UseGraphql } from "@efkit/graphql";
import { UseHttp } from "@efkit/http";
import { Procedure, UseTrpc } from "@efkit/rpc-trpc";
import { Payload, Response } from "@efkit/schema/trpc";
import { Context, Effect, Layer, Schema } from "effect";
import { HttpServer } from "effect/http";
import { GraphQLObjectType, GraphQLSchema, GraphQLString } from "graphql";
import { expect, it } from "vitest";
import { httpHost } from "#test-platform";
import { yoga } from "../src/index.js";
import { runApplication } from "./run-application.js";

it("supports RPC routes under the owning module's HTTP prefix", async () => {
  const schema = new GraphQLSchema({
    query: new GraphQLObjectType({ name: "Query", fields: { hello: { type: GraphQLString } } }),
  });
  @GraphqlOperation({ kind: "query", name: "hello" })
  class Hello {
    handle() {
      return "hello";
    }
  }
  @Procedure("echo", "query")
  @Payload(Schema.String)
  @Response(Schema.String)
  class Echo {
    handle() {
      return "echo";
    }
  }
  @Module()
  @UseHttp({ handlers: [] }, { server: { url: "/v1" } })
  @UseGraphql({ adapter: yoga({ schema }), handlers: [Hello] })
  @UseTrpc({ handlers: [Echo] })
  class Root {}
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const services = yield* Layer.build(httpHost());
        const server = Context.get(services, HttpServer.HttpServer);
        yield* runApplication(
          Root,
          Effect.gen(function* () {
            const url = HttpServer.formatAddress(server.address);
            yield* Effect.promise(async () => {
              const graphql = await fetch(`${url}/v1/graphql`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ query: "{ hello }" }),
              });
              expect(await graphql.json()).toEqual({ data: { hello: "hello" } });
              const trpc = await fetch(`${url}/v1/echo?input=%22hello%22`);
              expect(await trpc.json()).toMatchObject({ result: { data: "echo" } });
            });
          }),
          { app: { logger: { level: "None" } } },
        ).pipe(Effect.provideContext(services));
      }),
    ),
  );
});
