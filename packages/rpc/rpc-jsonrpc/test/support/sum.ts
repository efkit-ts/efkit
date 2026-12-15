import type { EventContext } from "@efkit/events";
import { Schema } from "effect";
import { JsonRpcMethod } from "../../src/index.js";
import { schema } from "./schema.js";

/** A `sum` method over positional numbers, the method most examples call. */
export function declareSum() {
  @JsonRpcMethod("sum")
  @schema.Payload(Schema.Array(Schema.Number))
  @schema.Response(Schema.Number)
  class Sum {
    handle(context: EventContext<unknown, number[]>) {
      return context.payload!.reduce((total, value) => total + value, 0);
    }
  }
  return Sum;
}
