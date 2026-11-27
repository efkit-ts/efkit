import type { EventContext } from "@effex/events";
import { SoapOperation } from "@effex/rpc-soap";
import { Schema } from "effect";

@SoapOperation({
  service: "Greeter",
  port: "GreeterPort",
  operation: "Hello",
  input: Schema.Struct({ name: Schema.String }),
  output: Schema.Struct({ greeting: Schema.String }),
})
export class SoapHelloHandler {
  async handle(context: EventContext<unknown, { name: string }>) {
    return { greeting: `Hello ${context.payload!.name}` };
  }
}
