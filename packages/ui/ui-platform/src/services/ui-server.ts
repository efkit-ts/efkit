import type { MetadataReader, ModuleClass } from "@efkit/core/contracts";
import type { HttpEventContext } from "@efkit/http";
import type { Effect } from "effect";
import { Context } from "effect";
import { HttpServerResponse } from "effect/http";
import type {
  UiEnvironment,
  UiLayoutDefinition,
  UiPageDefinition,
  UiRouteSource,
} from "../types/ui.js";
import type { UiRouteHandler } from "./ui-route-handler.js";

/** What `UiModule` builds from the pages `@UseUi` mounts. */
export interface UiPlan {
  /** Every registered page, and each parent page they name, by module. */
  readonly pages: ReadonlyMap<ModuleClass, UiPageDefinition>;
  /** Every layout the pages name, by module. */
  readonly layouts: ReadonlyMap<ModuleClass, UiLayoutDefinition>;
  /** The registered pages, for matching a pathname. */
  readonly routes: readonly UiRouteSource[];
  readonly metadata: MetadataReader;
}

/** The serving side of the UI: built once at startup, read by every page's route handler. */
export class UiServer extends Context.Service<
  UiServer,
  {
    /** Renders one mounted page: each `load()` reading through its module's own view. */
    page(
      context: HttpEventContext,
      route: UiRouteHandler,
    ): Effect.Effect<HttpServerResponse.HttpServerResponse, unknown, unknown>;
    /**
     * The environment of the page a pathname matches, for work the browser asks the server for;
     * undefined when no page matches.
     */
    scope(pathname: string): Effect.Effect<UiEnvironment | undefined, unknown, unknown>;
  }
>()("efkit/ui/UiServer") {}
