import type { MetadataReader, ModuleClass } from "@efkit/core/contracts";
import type { HttpEventContext } from "@efkit/http";
import type { Effect } from "effect";
import { Context } from "effect";
import { HttpServerResponse } from "effect/http";
import type { UiClass } from "../types/ui.js";
import type {
  Environment,
  UiLayoutDefinition,
  UiMounted,
  UiPageDefinition,
  UiRouteSource,
  UiSlotDefinition,
  UiSlotHost,
} from "../types/ui.js";
import type { UiRouteHandler } from "./ui-route-handler.js";

/** What `UiModule` builds from the routes every module's `@UseUi` mounts. */
export interface UiPlan {
  /** Every mounted page, by handler class. */
  readonly pages: ReadonlyMap<UiClass, UiPageDefinition & UiMounted>;
  /** Every mounted layout, by handler class. */
  readonly layouts: ReadonlyMap<UiClass, UiLayoutDefinition & UiMounted>;
  /** Every mounted `@Slot`, by name. */
  readonly slots: ReadonlyMap<string, UiSlotDefinition & UiMounted>;
  /** Every page's layouts, outermost first: those whose path is a prefix of the page's route. */
  readonly chains: ReadonlyMap<UiClass, readonly UiClass[]>;
  /** Where every slot page renders. */
  readonly hosts: ReadonlyMap<UiClass, UiSlotHost>;
  /** Every mounted action, by tag. */
  readonly actions: ReadonlyMap<
    string,
    {
      readonly handler: UiClass;
      readonly owner: ModuleClass;
    }
  >;
  /** The mounted pages, for matching a pathname. */
  readonly routes: readonly UiRouteSource[];
  readonly metadata: MetadataReader;
}

/** The serving side of the UI: built once at startup, read by every page's route handler. */
export class UiServer extends Context.Service<
  UiServer,
  {
    /** Renders one matched page: each `handle()` as an event of its module. */
    page(
      context: HttpEventContext,
      route: UiRouteHandler,
    ): Effect.Effect<HttpServerResponse.HttpServerResponse, unknown, unknown>;
    /**
     * The payload of the page the address of `request` names, for a browser that renders the page
     * itself; `context` is the handler's, `request` the page's own address and headers.
     */
    serve(
      context: HttpEventContext,
      request: Request,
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
