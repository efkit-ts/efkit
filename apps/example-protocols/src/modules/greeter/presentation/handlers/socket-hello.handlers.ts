import type { MessagingEventContext } from "@effex/messaging";
import { OnMessage } from "@effex/messaging";

@OnMessage("hello")
export class SocketHelloHandler {
  handle(context: MessagingEventContext) {
    console.log("Socket.IO hello", context.payload);
  }
}
