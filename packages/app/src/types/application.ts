import type { Token } from "@effex/core/contracts";

export interface ApplicationOptions<RootOptions = never> {
  readonly config?: Readonly<Record<string, unknown>>;
  readonly module?: RootOptions;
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
  get<T>(token: Token<T>): T;
  start(): Promise<void>;
  shutdown(): Promise<void>;
}
