import { Model } from "@efkit/schema";
import { Schema } from "effect";

export class GreetingBody extends Model<GreetingBody>("GreetingBody")({
  name: Schema.String.check(Schema.isMinLength(1)).annotate({
    description: "Nonempty name to greet",
    examples: ["Ada"],
  }),
}) {}
