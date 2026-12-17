import { Schema, Stream } from "effect";

export class Ticks extends Schema.TaggedClass<Ticks>()("live.ticks", {}) {
  declare readonly "~result": Stream.Stream<number>;
}
