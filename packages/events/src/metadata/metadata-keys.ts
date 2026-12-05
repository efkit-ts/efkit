import { createToken } from "@efkit/core/contracts";
import type {
  EventKey,
  EventLifecycle,
  EventMatcher,
  EventOrder,
  MiddlewareRegistration,
} from "../types/events.js";

export const eventMetadata = {
  middleware: createToken<boolean>("events:middleware"),
  event: createToken<EventKey>("events:handler"),
  matcher: createToken<EventMatcher>("events:matcher"),
  order: createToken<EventOrder>("events:order"),
  timeout: createToken<number>("events:timeout"),
  errorMatch: createToken<import("../decorators/on-error.js").ErrorMatch>("events:error-match"),
  methods:
    createToken<
      readonly ({ readonly name: string; readonly lifecycle: EventLifecycle } & EventOrder)[]
    >("events:stage-methods"),
  attached: createToken<readonly MiddlewareRegistration[]>("events:attached-middleware"),
};
