import { Schema } from "effect";

export class Stats extends Schema.TaggedClass<Stats>()("counter.stats", {}) {
  declare readonly "~result": string;
}
