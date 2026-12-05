import { Schema } from "effect";

/** A row of the CSV import: cells are strings, so `age` is read through a string transformation. */
export const Person = Schema.Struct({
  name: Schema.String.annotate({ description: "Full name", examples: ["Ada"] }),
  age: Schema.FiniteFromString.annotate({ description: "Age in years", examples: [36] }),
});
