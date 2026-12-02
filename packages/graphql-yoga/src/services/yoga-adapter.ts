import type { GraphqlSchemaOptions } from "@effex/graphql";
import type { RpcAdapter, RpcServeContext } from "@effex/rpc";
import type { HttpServerRequest } from "effect/http";
import { bindGraphqlSchema, compileGraphqlSchema } from "@effex/graphql";
import { FetchHandler } from "@effex/http";
import { HostCalls } from "@effex/rpc";
import { Effect } from "effect";
import { buildASTSchema } from "graphql";
import { createYoga } from "graphql-yoga";

export class YogaAdapter implements RpcAdapter {
  readonly #http = new FetchHandler();

  constructor(private readonly options: GraphqlSchemaOptions) {}

  handle(request: HttpServerRequest.HttpServerRequest) {
    return this.#http.handle(request);
  }

  serve(context: RpcServeContext) {
    const { options } = this;
    const http = this.#http;
    return Effect.gen(function* () {
      const calls = new HostCalls(yield* Effect.context<never>());
      const source =
        options.schema ??
        buildASTSchema(compileGraphqlSchema(context.registrations, context.metadata));
      const schema = bindGraphqlSchema(source, context, calls, options);
      const yoga = yield* Effect.acquireRelease(
        Effect.sync(() =>
          createYoga({
            schema,
            graphqlEndpoint: options.path ?? "/graphql",
            graphiql: false,
            landingPage: false,
            logging: false,
            disposeOnProcessTerminate: false,
            maxRequestBodySize: 1_048_576,
            context: ({ request }) => ({ signal: request.signal }),
          }),
        ),
        (instance) => Effect.promise(() => Promise.resolve(instance.dispose())),
      );
      yield* http.prepare((request) => {
        const url = new URL(request.url);
        url.pathname = options.path ?? "/graphql";
        return Promise.resolve(yoga.fetch(new Request(url, request)));
      });
      yield* Effect.addFinalizer(calls.abortAll);
      return Effect.never;
    });
  }
}
