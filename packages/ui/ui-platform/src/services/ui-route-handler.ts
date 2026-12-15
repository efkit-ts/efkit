import type { DIContainer } from "@efkit/core/contracts";
import type { HttpEventContext } from "@efkit/http";
import type { HttpServerResponse } from "effect/http";
import { Effect } from "effect";
import type { UiPageModule } from "../types/ui.js";
import { UiServer } from "./ui-server.js";

/**
 * The HTTP handler of one page. `@UseUi` registers a subclass with `@Get` on the page's route,
 * binding the page module's instance and the application's container view; the work is the
 * prebuilt pipeline of every page.
 */
export abstract class UiRouteHandler {
  abstract page(): UiPageModule;

  container(): DIContainer {
    throw new Error(`${this.constructor.name} is not bound to a module`);
  }

  handle(
    context: HttpEventContext,
  ): Effect.Effect<HttpServerResponse.HttpServerResponse, unknown, unknown> {
    return Effect.flatMap(Effect.service(UiServer), (server) => server.page(context, this));
  }
}
