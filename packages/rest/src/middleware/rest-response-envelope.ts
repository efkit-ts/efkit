import type { HttpEventContext } from "@efkit/http";
import type { Schema } from "effect";
import { Middleware, OnStage } from "@efkit/events";
import { HttpRequestLifecycle } from "@efkit/http";
import { HttpResponseSerializationMiddleware } from "@efkit/schema/http";
import { Effect, Schema as S } from "effect";
import { HttpServerResponse } from "effect/http";

interface ListQuery {
  readonly paging?: { readonly index: number; readonly size: number };
  readonly sort?: readonly string[];
}

@Middleware()
export class RestResponseEnvelopeMiddleware {
  @OnStage(HttpRequestLifecycle, "response")
  envelope(
    context: HttpEventContext,
    options: { readonly model: Schema.Constraint; readonly listMetadata: boolean },
  ) {
    const serialized = HttpResponseSerializationMiddleware.getSerialized(context);
    if (!serialized) {
      return Effect.void;
    }
    const { response, value } = serialized;
    if (value === null) {
      context.result = HttpServerResponse.setBody(response, HttpServerResponse.empty().body);
      return Effect.void;
    }
    // The result-stage schema has validated and JSON-encoded the data.
    const { data, total } = value as { readonly data: unknown; readonly total?: number };
    const query = options.listMetadata
      ? (context.payload as { query: ListQuery }).query
      : undefined;
    const paging = query?.paging;
    const sort = query?.sort;
    const envelope = {
      data,
      ...(paging || sort
        ? {
            metadata: {
              ...(paging && {
                pageIndex: paging.index,
                pageSize: paging.size,
                ...(total !== undefined && { total }),
              }),
              ...(sort && {
                orderBy: Object.fromEntries(
                  sort.map((field) =>
                    field.startsWith("-") ? [field.slice(1), "DESC"] : [field, "ASC"],
                  ),
                ),
              }),
            },
          }
        : {}),
    };
    return S.decodeUnknownEffect(options.model)(envelope).pipe(
      Effect.flatMap((body) => HttpServerResponse.json(body)),
      Effect.map((finalResponse) => {
        context.result = HttpServerResponse.setBody(response, finalResponse.body);
      }),
    );
  }
}
