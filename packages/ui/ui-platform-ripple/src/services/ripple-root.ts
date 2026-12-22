import type { UiPageView, UiView } from "@efkit/ui-platform";
import type { Component, Renderable } from "ripple";
import { serverRouter } from "@efkit/ui-platform/router";
import { rippleElement } from "../lib/ripple-element.js";
import { slotsOf } from "./slots-of.js";
import { RouterContext } from "./ui-router-context.js";
import { within } from "./within.js";

/**
 * The view as one root component: each layout wraps the next with its own props, and the page
 * ends the chain with its own. A slot page is in the `slots` of its host, under its name.
 */
export function rippleRoot(view: UiView): Component {
  const { slotted } = view;
  const render = (page: UiPageView, extra?: Record<string, unknown>) =>
    within(
      page.component,
      page.environment,
    )({
      ...page.props,
      slots: { ...slotsOf(page.props.slots), ...extra },
    });
  const slottedElement = slotted && rippleElement(() => render(slotted.page));
  const own = slotted && slottedElement ? { [slotted.name]: slottedElement } : undefined;
  const page =
    view.page && (() => render(view.page!, slotted?.layout === undefined ? own : undefined));
  const chain = view.layouts.reduceRight<(() => unknown) | undefined>(
    (inner, layout, index) => () =>
      within(
        layout.component,
        layout.environment,
      )({
        ...layout.props,
        slots: {
          ...slotsOf(layout.props.slots),
          ...(slotted?.layout === index ? own : undefined),
        },
        children: inner && rippleElement(() => inner()),
      }),
    page,
  );
  return () => {
    RouterContext.set(serverRouter(view));
    return chain?.() as Renderable | void;
  };
}
