import { Schema } from "effect";

export const SignupSchema = Schema.Struct({
  email: Schema.NonEmptyString.pipe(Schema.annotateKey({ messageMissingKey: "Email is required" })),
  name: Schema.String,
});
