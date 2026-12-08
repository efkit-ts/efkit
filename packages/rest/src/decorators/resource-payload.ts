import { Schema } from "effect";
import type { CreateQueryPayload } from "./create-query-payload.js";
import { isPredefinedQuery } from "./is-predefined-query.js";

export function resourcePayload(
  path: Schema.Constraint,
  options: {
    body?: { readonly body: Schema.Constraint } | undefined;
    query?: Schema.Constraint | undefined;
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
  return {
    path,
    ...body,
    ...(wireQuery ? { query: wireQuery } : {}),
  };
}
