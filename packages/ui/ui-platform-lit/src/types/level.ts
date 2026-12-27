import type { Environment } from "@efkit/ui-platform";
import type { ReactiveControllerHost } from "lit";
import type { RouterHost } from "./router-host.js";

/** What a level binds to its components: the module environment, router and render side. */
export interface ElementLevel {
  readonly environment: Environment | undefined;
  readonly routerHost: RouterHost | undefined;
  readonly server: boolean;
}

/** A LitElement host with the internal level the renderer binds to it. */
export type LevelHost = HTMLElement &
  ReactiveControllerHost & {
    __efkitLevel?: ElementLevel;
  };
