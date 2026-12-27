import type { HttpEventContext } from "@efkit/http";
import type { HttpServerResponse } from "effect/http";
import { Context, Effect } from "effect";
import type { UiClass } from "../types/ui.js";
import { UiServer } from "./ui-server.js";

/**
 * The HTTP handler of one page. `@UseUi` registers a subclass with `@Get` on the page's route;
 * the work is the prebuilt pipeline of every page.
 */
export abstract class UiRouteHandler {
  abstract page(): UiClass;

  handle(
    context: HttpEventContext,
  ): Effect.Effect<HttpServerResponse.HttpServerResponse, unknown, unknown> {
    return Effect.withFiber((fiber) =>
      Context.getUnsafe(fiber.context, UiServer).page(context, this),
    );
  }
}
