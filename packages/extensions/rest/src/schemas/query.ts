import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";
import { listQueries } from "./list-queries.js";

const positiveInteger = Schema.FiniteFromString.check(Schema.isInt(), Schema.isGreaterThan(0));
const sortField = Schema.String.check(Schema.isPattern(/^-?[^,\s-][^,\s]*$/u));
const sort = Schema.String.pipe(
  Schema.decodeTo(
    Schema.Array(sortField),
    SchemaTransformation.transform<readonly string[], string>({
      decode: (value) => value.split(","),
      encode: (fields) => fields.join(","),
    }),
  ),
);

/** Decode the standard list query. Use this schema with `ReadMany`. */
export function CreateQueryPayload<F extends Schema.Constraint>(filter: F) {
  const query = Schema.Struct({
    filter: Schema.optionalKey(filter),
    paging: Schema.optionalKey(Schema.Struct({ index: positiveInteger, size: positiveInteger })),
    sort: Schema.optionalKey(sort),
  }).pipe(Schema.encodeKeys({ paging: "page" }));
  listQueries.add(query);
  return query;
}
