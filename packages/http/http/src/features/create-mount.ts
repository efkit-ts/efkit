import type { EventBus } from "@efkit/events";
import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as Effect from "effect/Effect";
import type { HttpPlan, OwnedEndpoint } from "../types/http-plan.js";
import { dispatchRequest } from "../events/dispatch-request.js";
import { RequestErrors } from "../routing/request-errors.js";

/** What every feature needs to attach itself to the router. */
export interface HttpMount {
  readonly bus: EventBus;
  readonly errors: RequestErrors | undefined;
  readonly headers: HttpPlan["headers"];
  readonly request: ReturnType<typeof dispatchRequest>;
  /** Runs one endpoint for a request, inside the request envelope and its own error boundary. */
  endpoint(
    endpoint: OwnedEndpoint,
  ): (request: HttpServerRequest.HttpServerRequest) => ReturnType<HttpMount["request"]["run"]>;
}

export function createMount(plan: HttpPlan, bus: EventBus): HttpMount {
  const reports =
    bus.hasErrorHandlers() ||
    [...plan.routes, ...plan.endpoints].some(({ owner }) => bus.hasErrorHandlers(owner)) ||
    bus.hasErrorHandlers(plan.manual?.owner) ||
    bus.hasErrorHandlers(plan.staticOwner);
  const errors = reports ? new RequestErrors(bus) : undefined;
  const request = dispatchRequest(bus, plan.root, plan.requestEvent);
  return {
    bus,
    errors,
    headers: plan.headers,
    request,
    endpoint: (endpoint) => (incoming) => {
      errors?.match(incoming, endpoint.errorBoundary ?? endpoint.owner);
      plan.headers?.match(incoming, endpoint.owner);
      return request.run(
        Effect.suspend(() => endpoint.dispatch(incoming, bus, endpoint.owner)),
        incoming,
      );
    },
  };
}
