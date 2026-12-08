import type { HttpEventContext } from "@efkit/http";
import { EventPriority, Middleware, OnStage } from "@efkit/events";
import { HttpRequestLifecycle } from "@efkit/http";
import { Effect, Schema } from "effect";
import { HttpServerResponse } from "effect/http";

@Middleware()
export class RestResponseMiddleware {
  @OnStage(HttpRequestLifecycle, "result", { priority: EventPriority.LAST })
  wrap(
    context: HttpEventContext,
    options: {
      readonly list: boolean;
      readonly paged: boolean;
      readonly status: number;
      readonly encode: (value: unknown) => Effect.Effect<unknown, Schema.SchemaError, unknown>;
    },
  ) {
    if (HttpServerResponse.isHttpServerResponse(context.result)) {
      throw new TypeError("Custom HTTP responses require responses: false");
    }
    let envelope: unknown;
    if (!options.list) {
      envelope = { status: "ok", data: context.result };
    } else {
      const result = context.result as readonly unknown[] | { data: unknown; total: number };
      const query = (context.payload as { query?: { paging?: { index: number; size: number } } })
        .query;
      const paging = query?.paging;
      const list = Array.isArray(result)
        ? { data: result, total: undefined }
        : (result as { data: unknown; total: number });
      if (
        options.paged &&
        paging !== undefined &&
        (typeof list.total !== "number" || !Number.isSafeInteger(list.total) || list.total < 0)
      ) {
        throw new TypeError("Paged REST results require a non-negative integer total");
      }
      envelope = {
        status: "ok",
        data: list.data,
        ...(options.paged && paging !== undefined
          ? { metadata: { pageIndex: paging.index, pageSize: paging.size, total: list.total } }
          : {}),
      };
    }
    return options.encode(envelope).pipe(
      Effect.orDie,
      Effect.flatMap((value) => HttpServerResponse.json(value, { status: options.status })),
      Effect.map((response) => {
        context.result = response;
      }),
    );
  }
}
