import { createToken } from "@effex/core/contracts";
import type {
  EventKey,
  EventLifecycle,
  EventMatcher,
  EventOrder,
  MiddlewareRegistration,
} from "../types/events.js";
import type { HttpMethod, HttpRouter } from "effect/http";

export const eventMetadata = {
  middleware: createToken<boolean>("events:middleware"),
  event: createToken<EventKey>("events:handler"),
  matcher: createToken<EventMatcher>("events:matcher"),
  order: createToken<EventOrder>("events:order"),
  errorMatch: createToken<"specific" | "category" | "error">("events:error-match"),
  route: createToken<{
    readonly method: HttpMethod.HttpMethod;
    readonly path: HttpRouter.PathInput;
    readonly event: symbol;
  }>("events:route"),
  methods:
    createToken<
      readonly ({ readonly name: string; readonly lifecycle: EventLifecycle } & EventOrder)[]
    >("events:stage-methods"),
  attached: createToken<readonly MiddlewareRegistration[]>("events:attached-middleware"),
};
