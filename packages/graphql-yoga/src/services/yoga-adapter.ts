import type { GraphqlSchemaOptions } from "@efkit/graphql";
import type { RpcAdapter, RpcServeContext } from "@efkit/rpc";
import type { HttpServerRequest } from "effect/http";
import { bindGraphqlSchema, compileGraphqlSchema } from "@efkit/graphql";
import { FetchHandler } from "@efkit/http";
import { HostCalls } from "@efkit/rpc";
import { Effect, Scope } from "effect";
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
      const subscriptionScope = yield* Scope.make();
      const schema = bindGraphqlSchema(source, context, calls, options, subscriptionScope);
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
      yield* http.prepare(async (request) => {
        const url = new URL(request.url);
        url.pathname = options.path ?? "/graphql";
        const incoming = new Request(url, request);
        const response = await yoga.fetch(incoming);
        const body = response.body;
        if (body && response.headers.get("content-type")?.startsWith("text/event-stream")) {
          // A response discarded before it is read still owns Yoga's heartbeat.
          const cancelUnread = () => {
            if (!body.locked) {
              void body.cancel().catch(() => {});
            }
          };
          if (incoming.signal.aborted) {
            cancelUnread();
          } else {
            incoming.signal.addEventListener("abort", cancelUnread, { once: true });
          }
        }
        return response;
      });
      yield* Effect.addFinalizer((exit) => Scope.close(subscriptionScope, exit));
      yield* Effect.addFinalizer(calls.abortAll);
      return Effect.never;
    });
  }
}
