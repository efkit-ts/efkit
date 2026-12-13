import type { ClientCallContext } from "../types/call.js";

/** Sends the request the earlier stages left on the context. Each `UseClient` registers its own subclass. */
export class ClientCallHandler {
  handle(context: ClientCallContext) {
    return context.send(context.request);
  }
}
