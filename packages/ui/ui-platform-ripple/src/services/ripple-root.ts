import type { UiView } from "@efkit/ui-platform";
import type { Component, Renderable } from "ripple";
import { rippleElement } from "../lib/ripple-element.js";
import { serverRouter } from "./server-router.js";
import { slotsOf } from "./slots-of.js";
import { RouterContext } from "./ui-router-context.js";
import { within } from "./within.js";

/**
 * The view as one root component: each layout wraps the next with its own props, and the page
 * ends the chain with its own.
 */
export function rippleRoot(view: UiView): Component {
  const page = () =>
    within(
      view.page.component,
      view.page.environment,
    )({
      ...view.page.props,
      slots: slotsOf(view.page.props.slots),
    });
  const chain = view.layouts.reduceRight(
    (inner, layout) => () =>
      within(
        layout.component,
        layout.environment,
      )({
        ...layout.props,
        slots: slotsOf(layout.props.slots),
        children: rippleElement(() => inner()),
      }),
    page,
  );
  return () => {
    RouterContext.set(serverRouter(view));
    return chain() as Renderable | void;
  };
}
