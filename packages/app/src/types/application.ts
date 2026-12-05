import type { ApplicationSettings, Token } from "@efkit/core/contracts";
import type { Context, Effect } from "effect";

/** The closed application settings: host settings under `app`, and module-owned settings under their keys. */
export type ApplicationOptions = ApplicationSettings;

export type ApplicationState =
  | "created"
  | "starting"
  | "running"
  | "stopping"
  | "stopped"
  | "failed";

export interface Application {
  readonly state: ApplicationState;
  get<I, S>(token: Context.Key<I, S>): S;
  get<T>(token: Token<T>): T;
  provide<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R>;
}

export interface ApplicationHost extends Application {
  start(): Promise<void>;
  shutdown(): Promise<void>;
}
