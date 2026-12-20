import type { Stream } from "effect";
import { Schema } from "effect";

/** Shared by the browser, which calls it, and the server, whose handler answers it. */
export class Visits extends Schema.TaggedClass<Visits>()("site.visits", {}) {
  /** What the handler answers: the visit count now, then after every visit. */
  declare readonly "~result": Stream.Stream<number>;
}
