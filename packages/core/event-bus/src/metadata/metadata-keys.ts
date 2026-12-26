import type * as Schema from "effect/Schema";
import { createToken } from "@efkit/core/contracts";
import type {
  ErrorMatch,
  EventDeclaration,
  EventLifecycle,
  EventOrder,
  MiddlewareRegistration,
} from "../types/events.js";

export const eventMetadata = {
  middleware: createToken<boolean>("events:middleware"),
  /** What `@On` declared for a handler: its key, matcher and order, and with `timeout` its budget. */
  declaration: createToken<EventDeclaration>("events:declaration"),
  /** The message class `@Action` declared for a handler. */
  action: createToken<Schema.Constraint>("events:action"),
  errorMatch: createToken<ErrorMatch>("events:error-match"),
  methods:
    createToken<
      readonly ({ readonly name: string; readonly lifecycle: EventLifecycle } & EventOrder)[]
    >("events:stage-methods"),
  attached: createToken<readonly MiddlewareRegistration[]>("events:attached-middleware"),
};
