import type * as Schema from "effect/Schema";

/** The tag of a message class made with `Schema.TaggedClass`: the event name its action is dispatched by. */
export function actionTag(message: Schema.Constraint): string {
  const tag = (message as { fields?: { _tag?: { ast?: { literal?: unknown } } } } | undefined)
    ?.fields?._tag?.ast?.literal;
  if (typeof tag !== "string") {
    throw new TypeError("An action is a class made with Schema.TaggedClass");
  }
  return tag;
}
