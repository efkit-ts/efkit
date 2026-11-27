import type { WsEventContext } from "@effex/messaging-ws";
import { OnMessage } from "@effex/messaging";

@OnMessage("echo")
export class EchoHandler {
  handle(context: WsEventContext) {
    return { echoed: context.message };
  }
}
