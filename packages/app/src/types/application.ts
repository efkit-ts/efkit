import type { Token } from "@effex/core/contracts";
import type { Context, Effect } from "effect";

export interface ApplicationOptions<RootOptions = never> {
  readonly config?: Readonly<Record<string, unknown>>;
  readonly module?: RootOptions;
  /**
   * Run as a command-line process. Modules still configure themselves, but serving work started
   * through `BackgroundWork` (servers, consumers, jobs that run until cancelled) does not start.
   */
  readonly cli?: boolean;
}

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
