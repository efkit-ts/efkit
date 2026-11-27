import type { MessagingEventContext } from "@effex/messaging";
import { OnMessage } from "@effex/messaging";
import { Payload } from "@effex/schema/messaging";
import { Schema } from "effect";

const Order = Schema.Struct({ eventName: Schema.Literal("created"), name: Schema.String });

@OnMessage("created")
@Payload(Order)
export class OrderCreatedHandler {
  handle(context: MessagingEventContext) {
    console.log("Consumed", context.payload);
  }
}
