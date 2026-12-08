import { UseMiddleware } from "@efkit/events";
import { HttpMiddlewareId } from "@efkit/http";
import { Schema } from "effect";
import type { CreateQueryPayload } from "./create-query-payload.js";
import { RestPayloadMiddleware } from "../middleware/rest-payload.js";
import { isPredefinedQuery } from "./is-predefined-query.js";

export function resourcePayload(
  path: Schema.Constraint,
  options: {
    body?: { readonly body: Schema.Constraint } | undefined;
    query?: Schema.Constraint | undefined;
    responses?: false | undefined;
  },
) {
  const { body, query } = options;
  const predefined = query !== undefined && isPredefinedQuery(query);
  const fields = predefined ? (query as ReturnType<typeof CreateQueryPayload>).fields : undefined;
  const wireQuery = fields
    ? Schema.Struct({
        filter: fields.filter.annotateKey({ style: "deepObject", explode: true }),
        page: fields.paging.annotateKey({ style: "deepObject", explode: true }),
        sort: fields.sort.annotateKey({ style: "form", explode: false }),
      })
    : query;
  const declaration = {
    path,
    ...body,
    ...(wireQuery ? { query: wireQuery } : {}),
  };
  const decodeQuery = query
    ? Schema.decodeUnknownEffect(
        Schema.fromURLSearchParams(
          Schema.toCodecStringTree(predefined ? Schema.toCodecArrayFromSingle(query) : query),
        ),
      )
    : undefined;
  return {
    declaration,
    middleware: UseMiddleware(
      RestPayloadMiddleware,
      {
        decodePath: Schema.decodeUnknownEffect(path),
        ...(decodeQuery ? { decodeQuery } : {}),
        ...(body ? { body } : {}),
        list: predefined,
        responses: options.responses !== false,
      },
      body ? { id: HttpMiddlewareId.payload, replace: true } : {},
    ),
  };
}
