import type { HttpEventContext } from "@efkit/http";
import { createToken } from "@efkit/core/extension";
import { EventPriority, Middleware, OnStage } from "@efkit/events";
import { HttpRequestLifecycle } from "@efkit/http";
import { Effect } from "effect";
import { HttpBody, HttpServerResponse } from "effect/http";

interface ListQuery {
  readonly paging?: { readonly index: number; readonly size: number };
  readonly sort?: readonly string[];
}

interface Serialized {
  readonly response: HttpServerResponse.HttpServerResponse;
  readonly encoded: { readonly data: unknown; readonly total?: number };
}

function envelope({ data, total }: Serialized["encoded"], query: ListQuery | undefined) {
  const { paging, sort } = query ?? {};
  if (!paging && !sort) {
    return { data };
  }
  return {
    data,
    metadata: {
      ...(paging ? { pageIndex: paging.index, pageSize: paging.size } : {}),
      ...(total === undefined ? {} : { total }),
      ...(sort
        ? {
            orderBy: Object.fromEntries(
              sort.map((field) =>
                field.startsWith("-") ? [field.slice(1), "DESC"] : [field, "ASC"],
              ),
            ),
          }
        : {}),
    },
  };
}

@Middleware()
export class RestResponseEnvelopeMiddleware {
  static readonly serialized = createToken<Serialized>("rest:serialized-response");

  @OnStage(HttpRequestLifecycle, "response", { priority: EventPriority.FIRST })
  wrap(context: HttpEventContext<{ query?: ListQuery }>, predefinedQuery: boolean) {
    const key = RestResponseEnvelopeMiddleware.serialized;
    const response = context.result;
    if (!context.store.has(key) || !HttpServerResponse.isHttpServerResponse(response)) {
      return Effect.void;
    }
    const serialized = context.store.get(key);
    // Don't rewrite a response whose body was replaced after schema serialization.
    if (response.body !== serialized.response.body) {
      return Effect.void;
    }
    const body = envelope(serialized.encoded, predefinedQuery ? context.payload?.query : undefined);
    return HttpBody.json(body).pipe(
      Effect.map((encoded) => {
        context.result = HttpServerResponse.setBody(response, encoded);
      }),
    );
  }
}
