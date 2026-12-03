import { Schema } from "effect";

export class InstallFailed extends Schema.TaggedError<InstallFailed>()("InstallFailed", {
  command: Schema.String,
  reason: Schema.TaggedUnion({
    Exited: { code: Schema.Number },
    Signaled: { signal: Schema.String },
  }),
}) {
  override get message(): string {
    const { reason } = this;
    return `${this.command} failed (${reason._tag === "Exited" ? reason.code : reason.signal})`;
  }
}
