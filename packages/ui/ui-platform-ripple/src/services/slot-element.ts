import type { UiComponent, UiEnvironment } from "@efkit/ui-platform";
import { rippleElement } from "../lib/ripple-element.js";
import { within } from "./within.js";

type Level = { readonly component: UiComponent; readonly environment: UiEnvironment };

/** A slot as Ripple renders it: an element whose render runs the slot in its own environment. */
export function slotElement(slot: Level & { readonly props: unknown }): object {
  return rippleElement(() =>
    within(slot.component, slot.environment)(slot.props as Record<string, unknown>),
  );
}
