import type { MessagingEventContext } from "@efkit/messaging";
import { OnMessage } from "@efkit/messaging";

@OnMessage("hello")
export class SocketHelloHandler {
  handle(context: MessagingEventContext) {
    console.log("Socket.IO hello", context.payload);
  }
}
