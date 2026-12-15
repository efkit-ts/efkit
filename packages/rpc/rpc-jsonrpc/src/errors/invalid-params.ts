import { Schema } from "effect";

/** The request `params` did not decode with the handler's `@Payload` schema. */
export class InvalidJsonRpcParams extends Schema.TaggedError<InvalidJsonRpcParams>()(
  "InvalidJsonRpcParams",
  { cause: Schema.Defect() },
) {}
