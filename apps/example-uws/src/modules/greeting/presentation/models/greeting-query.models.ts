import { Model } from "@effex/schema";
import { Schema } from "effect";

export class GreetingQuery extends Model<GreetingQuery>("GreetingQuery")({
  name: Schema.optionalKey(
    Schema.ArrayEnsure(
      Schema.String.annotate({ description: "Name to greet; the first repeated value is used" }),
    ),
  ),
}) {}
