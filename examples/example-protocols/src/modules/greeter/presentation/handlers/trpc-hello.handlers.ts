import type { EventContext } from "@efkit/events";
import { Procedure } from "@efkit/rpc-trpc";
import { Payload, Response } from "@efkit/schema/trpc";
import { Schema } from "effect";

const Input = Schema.Struct({ name: Schema.String });

@Procedure("hello", "query")
@Payload(Input)
@Response(Schema.Struct({ greeting: Schema.String }))
export class TrpcHelloHandler {
  handle(context: EventContext<unknown, { name: string }>) {
    return { greeting: `Hello ${context.payload!.name}` };
  }
}
