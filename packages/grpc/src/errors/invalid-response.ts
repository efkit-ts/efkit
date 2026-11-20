import { Data } from "effect";

export class InvalidGrpcResponse extends Data.TaggedError("InvalidGrpcResponse")<{
  readonly cause: unknown;
}> {}
