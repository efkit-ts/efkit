import type { EventContext } from "@effex/events";
import { TrpcProcedure } from "@effex/rpc-trpc";
import { Schema } from "effect";

@TrpcProcedure({
  name: "hello",
  type: "query",
  input: Schema.Struct({ name: Schema.String }),
  output: Schema.Struct({ greeting: Schema.String }),
})
export class TrpcHelloHandler {
  handle(context: EventContext<unknown, { name: string }>) {
    return { greeting: `Hello ${context.payload!.name}` };
  }
}
