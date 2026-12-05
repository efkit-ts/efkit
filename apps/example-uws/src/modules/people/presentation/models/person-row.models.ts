import { Schema } from "effect";

/** A row of the CSV export, with `age` as a number. */
export const PersonRow = Schema.Struct({
  name: Schema.String.annotate({ description: "Full name", examples: ["Ada"] }),
  age: Schema.Number.annotate({ description: "Age in years", examples: [36] }),
});
