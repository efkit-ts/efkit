import * as Schema from "effect/Schema";

export const User = Schema.Struct({
  id: Schema.Number,
  name: Schema.String,
  email: Schema.String,
  tags: Schema.Array(Schema.String),
  active: Schema.Boolean,
});
