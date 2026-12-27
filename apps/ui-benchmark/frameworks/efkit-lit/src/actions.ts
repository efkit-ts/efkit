import { Schema } from "effect";

export class Increment extends Schema.TaggedClass<Increment>()("bench.increment", {}) {
  declare readonly "~result": number;
}

export class Late extends Schema.TaggedClass<Late>()("bench.late", {}) {
  declare readonly "~result": string;
}
