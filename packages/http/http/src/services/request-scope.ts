import type { Scope } from "effect";
import { Context } from "effect";

/** The transport request scope, which can outlive an individual event. */
export class RequestScope extends Context.Service<RequestScope, Scope.Scope>()(
  "efkit/http/RequestScope",
) {}
