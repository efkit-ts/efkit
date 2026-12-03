import type { GraphqlSchemaOptions } from "@effex/graphql";
import type { RpcAdapter, RpcServeContext } from "@effex/rpc";
import type { HttpServerRequest } from "effect/http";
import { ApolloServer } from "@apollo/server";
import { ApolloServerPluginLandingPageDisabled } from "@apollo/server/plugin/disabled";
import { bindGraphqlSchema, compileGraphqlSchema } from "@effex/graphql";
import { FetchHandler } from "@effex/http";
import { HostCalls } from "@effex/rpc";
import { Cause, Effect } from "effect";
import { buildASTSchema, GraphQLError } from "graphql";
import { executeHttp } from "./execute-http.js";

export class ApolloAdapter implements RpcAdapter {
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
      const apollo = new ApolloServer<{ signal: AbortSignal }>({
        schema,
        includeStacktraceInErrorResponses: false,
        formatError: (formatted, error) =>
          error instanceof GraphQLError && error.originalError
            ? {
                message: "Internal server error",
                ...(formatted.path === undefined ? {} : { path: formatted.path }),
                extensions: { code: "INTERNAL_SERVER_ERROR" },
              }
            : formatted,
        plugins: [ApolloServerPluginLandingPageDisabled()],
      });
      yield* Effect.acquireRelease(
        Effect.tryPromise({
          try: () => apollo.start(),
          catch: (cause) =>
            new Cause.UnknownError(cause, cause instanceof Error ? cause.message : String(cause)),
        }),
        () => Effect.promise(() => apollo.stop()),
      );
      yield* http.prepare((request) => executeHttp(apollo, request));
      yield* Effect.addFinalizer(calls.abortAll);
      return Effect.never;
    });
  }
}
