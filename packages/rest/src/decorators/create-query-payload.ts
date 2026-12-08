import { Schema } from "effect";
import { queryMarker } from "./query-marker.js";

export function CreateQueryPayload<F extends Schema.Constraint>(filter: F) {
  const schema = Schema.Struct({
    filter: Schema.optionalKey(filter),
    paging: Schema.optionalKey(
      Schema.Struct({
        index: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
        size: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
      }),
    ),
    sort: Schema.optionalKey(Schema.Array(Schema.NonEmptyString)),
  });
  Object.defineProperty(schema, queryMarker, { value: true });
  return schema;
}
