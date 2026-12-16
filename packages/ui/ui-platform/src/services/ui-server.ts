import type { MetadataReader, ModuleClass } from "@efkit/core/contracts";
import type { HttpEventContext } from "@efkit/http";
import type { Effect } from "effect";
import { Context } from "effect";
import { HttpServerResponse } from "effect/http";
import type {
  Environment,
  UiLayoutDefinition,
  UiPageDefinition,
  UiRouteSource,
  UiSlotDefinition,
  UiSlotHost,
} from "../types/ui.js";
import type { UiRouteHandler } from "./ui-route-handler.js";

/** What `UiModule` builds from the routes `@UseUi` mounts. */
export interface UiPlan {
  /** Every mounted page, by module. */
  readonly pages: ReadonlyMap<ModuleClass, UiPageDefinition>;
  /** Every mounted layout, by module. */
  readonly layouts: ReadonlyMap<ModuleClass, UiLayoutDefinition>;
  /** Every slot a mounted page or layout renders, by module. */
  readonly slots: ReadonlyMap<ModuleClass, UiSlotDefinition>;
  /** Every page's layouts, outermost first: those whose path is a prefix of the page's route. */
  readonly chains: ReadonlyMap<ModuleClass, readonly ModuleClass[]>;
  /** The host of every slot page. */
  readonly hosts: ReadonlyMap<ModuleClass, UiSlotHost>;
  /** The mounted pages, for matching a pathname. */
  readonly routes: readonly UiRouteSource[];
  readonly metadata: MetadataReader;
}

/** The serving side of the UI: built once at startup, read by every page's route handler. */
export class UiServer extends Context.Service<
  UiServer,
  {
    /** Renders one matched page: each `load()` reading through its module's own view. */
    page(
      context: HttpEventContext,
      route: UiRouteHandler,
    ): Effect.Effect<HttpServerResponse.HttpServerResponse, unknown, unknown>;
    /**
     * The environment of the page a pathname matches, for work the browser asks the server for;
     * undefined when no page matches.
     */
    scope(pathname: string): Effect.Effect<Environment | undefined, unknown, unknown>;
    /**
     * The page the `@ErrorPage` declarations of a root module choose for a failure; undefined
     * when none answers it, the request does not ask for HTML, or the page cannot be written.
     */
    error(
      root: ModuleClass,
      context: unknown,
    ): Effect.Effect<HttpServerResponse.HttpServerResponse | undefined, unknown, unknown>;
  }
>()("efkit/ui/UiServer") {}
