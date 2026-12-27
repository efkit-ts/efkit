import type { Environment } from "@efkit/ui-platform";
import type { ReactiveControllerHost } from "lit";
import type { RouterHost } from "./router-host.js";

/** What a level binds to its components: the module environment, router and render side. */
export interface ElementLevel {
  readonly environment: Environment | undefined;
  readonly routerHost: RouterHost | undefined;
  readonly server: boolean;
}

/** A Lit reactive controller host, with the connection state controllers use to manage subscriptions. */
export interface HookHost extends ReactiveControllerHost {
  readonly isConnected: boolean;
}

/** The host of a functional Lit template component rendered by the view template. */
export interface TemplateHost extends HookHost {
  readonly key: string;
  component?: unknown;
  environment: Environment | undefined;
  routerHost: RouterHost | undefined;
  server: boolean;
  visited: boolean;
}

/** The per-render hook state: the host, its controller slots, and the level the component belongs to. */
export interface HookContext {
  readonly host: HookHost;
  readonly slots: unknown[];
  cursor: number;
  getLevel(): ElementLevel;
}
