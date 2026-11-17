import { createToken } from "@effex/core/contracts";
import type { EventKey, EventMatcher, MiddlewareRegistration } from "../types/events.js";

export const eventMetadata = {
  middleware: createToken<boolean>("events:middleware"),
  event: createToken<EventKey>("events:handler"),
  matcher: createToken<EventMatcher>("events:matcher"),
  methods: createToken<readonly string[]>("events:stage-methods"),
  attached: createToken<readonly MiddlewareRegistration[]>("events:attached-middleware"),
};
