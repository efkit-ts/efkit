import type { WsEventContext } from "@efkit/messaging-ws";
import { OnMessage } from "@efkit/messaging";

@OnMessage("echo")
export class EchoHandler {
  handle(context: WsEventContext) {
    return { echoed: context.message };
  }
}
