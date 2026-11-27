import { Data } from "effect";

export class InvalidGrpcPayload extends Data.TaggedError("InvalidGrpcPayload")<{
  readonly cause: unknown;
}> {}
