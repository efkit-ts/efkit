import type * as Scope from "effect/Scope";
import * as Context from "effect/Context";

/** The transport request scope, which can outlive an individual event. */
export class RequestScope extends Context.Service<RequestScope, Scope.Scope>()(
  "efkit/http/RequestScope",
) {}
