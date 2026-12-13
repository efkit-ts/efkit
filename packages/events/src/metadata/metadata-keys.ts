import { createToken } from "@efkit/core/contracts";
import type {
  EventDeclaration,
  EventLifecycle,
  EventOrder,
  MiddlewareRegistration,
} from "../types/events.js";

export const eventMetadata = {
  middleware: createToken<boolean>("events:middleware"),
  /** What `@On` declared for a handler: its key, matcher and order, and with `timeout` its budget. */
  declaration: createToken<EventDeclaration>("events:declaration"),
  errorMatch: createToken<import("../decorators/on-error.js").ErrorMatch>("events:error-match"),
  methods:
    createToken<
      readonly ({ readonly name: string; readonly lifecycle: EventLifecycle } & EventOrder)[]
    >("events:stage-methods"),
  attached: createToken<readonly MiddlewareRegistration[]>("events:attached-middleware"),
};
