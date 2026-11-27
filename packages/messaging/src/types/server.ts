import type { ModuleClass, Token } from "@effex/core/contracts";
import type { ErrorHandlerOptions, HandlerClass } from "@effex/events";
import type { Effect, Schema, Scope } from "effect";
import type { MessagingErrorReporter, MessagingCodec, MessagingRecord } from "./messaging.js";

export interface MessagingConsumer {
  consume(
    dispatch: (record: MessagingRecord) => Effect.Effect<void, unknown>,
    reportError: MessagingErrorReporter,
  ): Effect.Effect<Effect.Effect<void, unknown>, unknown, Scope.Scope>;
}

export interface ConsumerServerDefinition {
  readonly channels?: readonly string[];
  readonly codec: MessagingCodec;
  readonly envelope?: Schema.Constraint;
  readonly inject?: readonly Token[];
  readonly acquire: (
    ...dependencies: never[]
  ) => Effect.Effect<MessagingConsumer, unknown, Scope.Scope>;
}

/** Socket protocols mount their transport while sharing EventModule admission and drain. */
export interface MountedMessagingServerDefinition {
  readonly channels?: readonly string[];
  readonly mount: (options: MessagingServerOptions) => (target: ModuleClass) => void;
}

export type MessagingServerDefinition = ConsumerServerDefinition | MountedMessagingServerDefinition;

export interface MessagingServerOptions extends ErrorHandlerOptions {
  readonly handlers: readonly HandlerClass[];
  readonly server: MessagingServerDefinition;
}
