import { Schema } from "effect";

export class ProtobufGenerationFailed extends Schema.TaggedError<ProtobufGenerationFailed>()(
  "ProtobufGenerationFailed",
  {
    schema: Schema.String,
    reason: Schema.TaggedUnion({
      Exited: { code: Schema.Number, stderr: Schema.String },
      Signaled: { signal: Schema.String, stderr: Schema.String },
      OutputLimit: { stream: Schema.String },
    }),
  },
) {
  override get message(): string {
    const { reason } = this;
    if (reason._tag === "OutputLimit") {
      return `${this.schema} is not valid protobuf: ${reason.stream} maxBuffer length exceeded`;
    }
    const ended = reason._tag === "Exited" ? `exit code ${reason.code}` : `signal ${reason.signal}`;
    return `${this.schema} is not valid protobuf: ${reason.stderr.trim() || ended}`;
  }
}
