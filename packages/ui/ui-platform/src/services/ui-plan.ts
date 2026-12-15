import type { MetadataReader, ModuleClass, ModuleUse, TypedToken } from "@efkit/core/contracts";
import type {
  UiLayoutDefinition,
  UiModuleOptions,
  UiPageDefinition,
  UiRouteSource,
} from "../types/ui.js";
import type { UiPlan } from "./ui-server.js";
import { uiMetadata } from "./ui-metadata.js";

/** Indexes a module and each one it nests inside, as the routes name them. */
function index<Definition extends { readonly parent?: ModuleClass }>(
  start: ModuleClass | undefined,
  definitions: Map<ModuleClass, Definition>,
  metadata: MetadataReader,
  key: TypedToken<Definition>,
  decorator: string,
): void {
  for (let module = start; module !== undefined; module = definitions.get(module)?.parent) {
    if (definitions.has(module)) {
      return;
    }
    const definition = metadata.get(key, module);
    if (!definition) {
      throw new TypeError(`${module.name} must be marked with ${decorator}`);
    }
    definitions.set(module, definition);
  }
}

/** What `@UseUi` mounts: each page, the parents and layouts they name. */
export function uiPlan(
  uses: readonly ModuleUse<UiModuleOptions>[],
  metadata: MetadataReader,
): UiPlan {
  const pages = new Map<ModuleClass, UiPageDefinition>();
  const layouts = new Map<ModuleClass, UiLayoutDefinition>();
  const routes: UiRouteSource[] = [];
  for (const { options } of uses) {
    if (options === undefined) {
      continue;
    }
    if (typeof options !== "object" || options === null) {
      throw new TypeError("UiModule options must be an object");
    }
    const { path = "/", pages: mounted } = options;
    if (typeof path !== "string" || !path.startsWith("/")) {
      throw new TypeError("UiModule path must start with /");
    }
    for (const page of mounted ?? []) {
      const definition = metadata.get(uiMetadata.page, page);
      if (!definition) {
        throw new TypeError(`${page.name} must be marked with @Page()`);
      }
      if (
        definition.route !== path &&
        !definition.route.startsWith(path === "/" ? "/" : `${path}/`)
      ) {
        throw new Error(
          `${page.name} is mounted under ${path} but its route is ${definition.route}`,
        );
      }
      routes.push({ page, route: definition.route });
      index(page, pages, metadata, uiMetadata.page, "@Page()");
      index(definition.layout, layouts, metadata, uiMetadata.layout, "@Layout()");
    }
  }
  for (const definition of pages.values()) {
    index(definition.layout, layouts, metadata, uiMetadata.layout, "@Layout()");
  }
  return { pages, layouts, routes, metadata };
}
