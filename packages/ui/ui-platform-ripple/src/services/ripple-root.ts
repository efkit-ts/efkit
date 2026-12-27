import type { UiPageView, UiView } from "@efkit/ui-platform";
import type { Component, Renderable } from "ripple";
import { serverRouter } from "@efkit/ui-platform/router";
import { rippleElement } from "../lib/ripple-element.js";
import { renderWithin } from "./render-within.js";
import { slotsOf } from "./slots-of.js";
import { RouterContext } from "./ui-router-context.js";

/**
 * The view as one root component: each layout wraps the next with its own props, and the page
 * ends the chain with its own. A slot page is in the `slots` of its host, under its name.
 */
export function rippleRoot(view: UiView): Component {
  const { slotted } = view;
  const render = (page: UiPageView, extra?: Record<string, unknown>) => {
    const elementSlots = slotsOf(page.props.slots);
    const props =
      elementSlots === undefined && extra === undefined
        ? page.props
        : {
            ...page.props,
            slots:
              elementSlots === undefined
                ? extra
                : extra === undefined
                  ? elementSlots
                  : { ...elementSlots, ...extra },
          };
    return renderWithin(page.component, page.environment, props as Record<string, unknown>);
  };
  const slottedElement = slotted && rippleElement(() => render(slotted.page));
  const own = slotted && slottedElement ? { [slotted.name]: slottedElement } : undefined;
  const page =
    view.page && (() => render(view.page!, slotted?.layout === undefined ? own : undefined));
  const chain = view.layouts.reduceRight<(() => unknown) | undefined>(
    (inner, layout, index) => () => {
      const extra = slotted?.layout === index ? own : undefined;
      const elementSlots = slotsOf(layout.props.slots);
      const props: Record<string, unknown> = {
        ...layout.props,
        children: inner && rippleElement(() => inner()),
      };
      if (elementSlots !== undefined || extra !== undefined) {
        props.slots =
          elementSlots === undefined
            ? extra
            : extra === undefined
              ? elementSlots
              : { ...elementSlots, ...extra };
      }
      return renderWithin(layout.component, layout.environment, props);
    },
    page,
  );
  return () => {
    RouterContext.set(serverRouter(view));
    return chain?.() as Renderable | void;
  };
}
