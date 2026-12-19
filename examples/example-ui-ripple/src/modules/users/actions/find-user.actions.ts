import { Schema } from "effect";

/** Shared by the browser, which calls it, and the server, whose handler runs it. */
export class FindUser extends Schema.TaggedClass<FindUser>()("users.find", {
  id: Schema.String,
}) {
  /** What the handler answers: the call is typed with it, and no server code is imported. */
  declare readonly "~result": { readonly name: string; readonly city: string };
}
