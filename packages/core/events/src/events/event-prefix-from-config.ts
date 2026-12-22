import { ApplicationConfig } from "@efkit/core";
import { eventPrefix } from "@efkit/event-bus";
import { Effect } from "effect";

/** The application's CloudEvents prefix, read from the ambient application config. */
export const eventPrefixFromConfig: Effect.Effect<string> = Effect.map(
  ApplicationConfig,
  (settings) => eventPrefix(settings.app?.name),
);
