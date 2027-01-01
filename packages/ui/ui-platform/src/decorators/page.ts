import { SetMetadata } from "@efkit/core";
import type {
  PageOptions,
  RouteDefinition,
  UiClass,
  UiComponent,
  UiComponentConstructor,
} from "../types/ui.js";
import { checkSlotNames } from "../lib/check-slot-names.js";
import { defineSlotName } from "../lib/define-slot-name.js";
import { metadataTokens } from "../services/ui-metadata.js";

/** An `effect/ui` `Route` is marked by its type id, which is compared here without importing it. */
const isRoute = (value: unknown): value is RouteDefinition =>
  typeof value === "object" &&
  value !== null &&
  (value as Record<string, unknown>)["~effect/ui/Route"] === "~effect/ui/Route";

/**
 * Makes a handler the page of one component, served on its route under its module's `@UseUi`
 * prefix. It renders inside every layout whose path is a prefix of that route, with its optional
 * server-side `handle()` and its slots. With `asSlot` the class also gets a static `slot()` that
 * returns that name. Its `head` reads the component's props.
 */
export function Page<Props>(
  component: ((props: Props) => unknown) | UiComponentConstructor,
  path: string | PageOptions<NoInfer<Props>> | RouteDefinition,
): (target: UiClass) => void {
  let options: PageOptions<Props>;
  if (typeof path === "string") {
    options = { path };
  } else if (isRoute(path)) {
    options = { path: path.path, route: path };
  } else {
    options = path;
  }
  if (typeof options?.path !== "string" || !options.path.startsWith("/")) {
    throw new TypeError("@Page requires a route starting with /");
  }
  checkSlotNames("@Page", options.slots);
  if (
    options.asSlot !== undefined &&
    (typeof options.asSlot !== "string" || options.asSlot === "")
  ) {
    throw new TypeError("@Page asSlot must be a non-empty slot name");
  }
  if (
    options.behind !== undefined &&
    (options.behind !== "shown" || options.asSlot === undefined)
  ) {
    throw new TypeError('@Page behind must be "shown", on a page declared asSlot');
  }
  const record = SetMetadata(
    metadataTokens.page,
    Object.freeze({ ...options, path: options.path, component: component as UiComponent }),
  );
  return (target) => {
    if (options.asSlot !== undefined) {
      defineSlotName(target, options.asSlot);
    }
    record(target);
  };
}
