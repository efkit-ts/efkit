import { Schema } from "effect";
import { queryMarker } from "./query-marker.js";

export function isPredefinedQuery(schema: Schema.Constraint): boolean {
  return queryMarker in schema;
}
