import { Schema, SchemaGetter } from "effect";
import { prepareListQuery } from "./prepare-list-query.js";

const positiveInteger = Schema.FiniteFromString.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(1),
);
const sort = Schema.String.pipe(
  Schema.decodeTo(
    Schema.Array(Schema.String.check(Schema.isPattern(/^-?[^,\s-][^,\s]*$/))).check(
      Schema.isMinLength(1),
    ),
    {
      decode: SchemaGetter.split(),
      encode: SchemaGetter.transform((fields) => fields.join(",")),
    },
  ),
);

/** Create the optional bracketed filter, paging, and comma-separated sort query. */
export function CreateQueryPayload<const F extends Schema.Constraint>(filterSchema: F) {
  const model = Schema.Struct({
    filter: Schema.optionalKey(filterSchema),
    paging: Schema.optionalKey(Schema.Struct({ index: positiveInteger, size: positiveInteger })),
    sort: Schema.optionalKey(sort),
  }).pipe(Schema.encodeKeys({ paging: "page" }));
  return Object.freeze({ model, prepare: prepareListQuery, objectStyle: "deepObject" as const });
}
