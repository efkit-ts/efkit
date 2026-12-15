import type { EventContext } from "@efkit/events";
import { JsonRpcMethod } from "@efkit/rpc-jsonrpc";
import { Payload, Response } from "@efkit/schema/jsonrpc";
import { Schema } from "effect";

const Input = Schema.Struct({ name: Schema.String });

@JsonRpcMethod("hello")
@Payload(Input)
@Response(Schema.Struct({ greeting: Schema.String }))
export class JsonRpcHelloHandler {
  handle(context: EventContext<unknown, { name: string }>) {
    return { greeting: `Hello ${context.payload!.name}` };
  }
}
