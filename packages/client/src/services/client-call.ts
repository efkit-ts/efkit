import type { ModuleClass } from "@effex/core/contracts";
import type { EventBus } from "@effex/events";
import type { ClientCallHandler } from "../events/client-call-handler.js";
import type { ClientCallContext, ClientIntercept } from "../types/call.js";

/** Binds `intercept` to the registration's call handler, owned by the declaring module. */
export function clientCall(
  bus: EventBus,
  handler: typeof ClientCallHandler,
  owner: ModuleClass,
): ClientIntercept {
  const dispatch = bus.prepareContextDispatch<ClientCallContext>(handler, {
    source: "client",
    module: owner,
  });
  return (request, send) =>
    dispatch((store) => ({
      input: request,
      request,
      send: send as ClientCallContext["send"],
      store,
      result: undefined,
    })) as ReturnType<typeof send>;
}
