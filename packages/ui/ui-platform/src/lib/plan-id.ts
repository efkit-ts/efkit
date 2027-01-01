import type { UiLayoutDefinition, UiPageDefinition, UiRouteSource } from "../types/ui.js";
import { hashOf } from "./hash-of.js";

/**
 * A name for the shape of a plan: its routes, each page's layouts, slot page and slot names. A
 * browser and a server with the same id read each other's payloads the same way; after a deploy
 * that changed the shape, they differ and the browser loads the page whole.
 */
export function planId(plan: {
  readonly routes: readonly UiRouteSource[];
  readonly chains: ReadonlyMap<UiRouteSource["page"], readonly UiRouteSource["page"][]>;
  readonly pages: ReadonlyMap<UiRouteSource["page"], UiPageDefinition>;
  readonly layouts: ReadonlyMap<UiRouteSource["page"], UiLayoutDefinition>;
}): string {
  const shape = {
    routes: plan.routes.map(({ page, route }) => [
      route,
      (plan.chains.get(page) ?? []).map((layout) => plan.layouts.get(layout)?.path),
      plan.pages.get(page)?.asSlot,
      plan.pages.get(page)?.behind,
      plan.pages.get(page)?.slots,
    ]),
    layouts: [...plan.layouts.values()].map(({ path, exact, slots }) => [path, exact, slots]),
  };
  return hashOf(shape);
}
