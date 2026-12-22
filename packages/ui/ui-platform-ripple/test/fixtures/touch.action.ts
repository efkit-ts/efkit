import { Schema } from "effect";

/** Asks, as an action does, for the page to be shown again before the call settles. */
export class Touch extends Schema.TaggedClass<Touch>()("counter.touch", {}) {}
