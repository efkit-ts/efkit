import { Schema } from "effect";
import { isPredefinedQuery } from "../decorators/is-predefined-query.js";

export function prepareRestPayloadOptions(
  path: Schema.Constraint,
  options: {
    body?: { readonly body: Schema.Constraint } | undefined;
    query?: Schema.Constraint | undefined;
  },
) {
  const { body, query } = options;
  const predefined = query !== undefined && isPredefinedQuery(query);
  const decodeQuery = query
    ? Schema.decodeUnknownEffect(
        Schema.fromURLSearchParams(
          Schema.toCodecStringTree(predefined ? Schema.toCodecArrayFromSingle(query) : query),
        ),
      )
    : undefined;
  return {
    decodePath: Schema.decodeUnknownEffect(path),
    ...(decodeQuery ? { decodeQuery } : {}),
    ...(body ? { body } : {}),
    list: predefined,
  };
}
