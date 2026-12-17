import { Schema } from "effect";

/** An action that answers after the shell: what a streamed render sends in a later chunk. */
export class WhoAmI extends Schema.TaggedClass<WhoAmI>()("late.who", {}) {
  declare readonly "~result": string;
}
