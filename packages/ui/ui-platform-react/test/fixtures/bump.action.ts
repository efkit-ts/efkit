import { Schema } from "effect";

export class Bump extends Schema.TaggedClass<Bump>()("counter.bump", { delta: Schema.Number }) {
  declare readonly "~result": number;
}
