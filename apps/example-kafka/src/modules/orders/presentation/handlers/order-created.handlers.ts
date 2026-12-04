import type { MessagingEventContext } from "@efkit/messaging";
import { OnMessage } from "@efkit/messaging";
import { Payload } from "@efkit/schema/messaging";
import { Schema } from "effect";

const Order = Schema.Struct({ eventName: Schema.Literal("created"), name: Schema.String });

@OnMessage("created")
@Payload(Order)
export class OrderCreatedHandler {
  handle(context: MessagingEventContext) {
    console.log("Consumed", context.payload);
  }
}
