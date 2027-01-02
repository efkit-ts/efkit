import type { ConfiguredModule, ModuleClass } from "@efkit/core/contracts";
import { UseModule } from "@efkit/core";
import { applyDecorators, metadata } from "@efkit/core/extension";
import type { UiClass, UiModuleOptions, UiOptions, UiRouteNamespace } from "../types/ui.js";
import { metadataTokens } from "../services/ui-metadata.js";

/** What `@UseUi` is built from: the module that records the routes, and any decorators it adds. */
export interface UiMount {
  /** The module that holds the routes in the module graph. */
  readonly module: {
    configure(options: UiModuleOptions): ConfiguredModule<ModuleClass, UiModuleOptions>;
  };
  /** More decorators for the module that mounts, from the routes it serves. */
  readonly extra?: (served: {
    readonly prefix: string;
    readonly pages: readonly UiClass[];
    readonly handlers: readonly UiClass[];
    readonly actions: readonly UiClass[];
    readonly headers: UiOptions["headers"];
  }) => readonly ((target: ModuleClass) => void)[];
}

const isClass = (value: unknown): value is UiClass => typeof value === "function";

const isRoute = (value: unknown): boolean =>
  isClass(value) &&
  (metadata.get(metadataTokens.page, value) !== undefined ||
    metadata.get(metadataTokens.layout, value) !== undefined ||
    metadata.get(metadataTokens.slot, value) !== undefined);

/** A route given as a class, or as the namespace of a file: the pages, layouts and slots it exports. */
function expand(route: UiClass | UiRouteNamespace): UiClass[] {
  if (isClass(route)) {
    return [route];
  }
  if (typeof route === "object" && route !== null) {
    return Object.values(route).filter(isClass).filter(isRoute);
  }
  throw new TypeError(
    "UseUi routes must be page, layout and slot classes, or the namespaces of their files",
  );
}

/** Makes `@UseUi`: the routes are recorded under the prefix, and `extra` adds what serves them. */
export function makeUseUi(mount: UiMount) {
  return (prefix: string, options: UiOptions): ((target: ModuleClass) => void) => {
    if (typeof prefix !== "string" || !prefix.startsWith("/")) {
      throw new TypeError("UseUi prefix must start with /");
    }
    const { routes } = options ?? {};
    if (!Array.isArray(routes)) {
      throw new TypeError(
        typeof routes === "string" || routes instanceof RegExp
          ? "UseUi routes given as a glob or a RegExp need the Vite plugin, which lists the files"
          : "UseUi routes must be an array of page, layout and slot classes, a glob or a RegExp",
      );
    }
    const actions = [...(options.actions ?? [])];
    const handlers = routes.flatMap(expand);
    const pages: UiClass[] = [];
    for (const handler of handlers) {
      if (metadata.get(metadataTokens.page, handler)) {
        pages.push(handler);
      }
    }
    for (const handler of handlers) {
      if (!isRoute(handler)) {
        throw new TypeError(
          `${handler.name} must be marked with @Page(), @Layout() or @Slot() to be a UI route`,
        );
      }
    }
    return (target) =>
      applyDecorators(
        UseModule(mount.module.configure({ prefix, routes: handlers, actions })),
        ...(mount.extra?.({ prefix, pages, handlers, actions, headers: options.headers }) ?? []),
      )(target);
  };
}
