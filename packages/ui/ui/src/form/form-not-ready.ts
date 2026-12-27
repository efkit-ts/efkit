import { Schema } from "effect";

/** The tagged error `token.submitted` fails with when no instance is active. */
export class FormNotReady extends Schema.TaggedError<FormNotReady>()("FormNotReady", {
  message: Schema.String,
}) {}
