import type { UiComponent, Environment } from "@efkit/ui-platform";
import { rippleElement } from "../lib/ripple-element.js";
import { renderWithin } from "./render-within.js";

type Level = { readonly component: UiComponent; readonly environment: Environment };

/** A slot as Ripple renders it: an element whose render runs the slot in its own environment. */
export function slotElement(slot: Level & { readonly props: unknown }): object {
  return rippleElement(() =>
    renderWithin(slot.component, slot.environment, slot.props as Record<string, unknown>),
  );
}
