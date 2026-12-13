import { Schema } from "effect";

/** The input is not JSON data, so no adapter can carry it unchanged. */
export class InvalidTaskInput extends Schema.TaggedError<InvalidTaskInput>()("InvalidTaskInput", {
  message: Schema.String,
}) {}
