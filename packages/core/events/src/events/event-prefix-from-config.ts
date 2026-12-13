import { ApplicationConfig } from "@efkit/core";
import { Effect } from "effect";
import { eventPrefix } from "./event-prefix.js";

/** The application's CloudEvents prefix, read from the ambient application config. */
export const eventPrefixFromConfig: Effect.Effect<string> = Effect.map(
  ApplicationConfig,
  (settings) => eventPrefix(settings.app?.name),
);
