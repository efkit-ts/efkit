import type { UiView } from "@efkit/ui-platform";
import type { Component, Renderable } from "ripple";
import { rippleElement } from "../lib/ripple-element.js";
import { slotsOf } from "./slots-of.js";
import { within } from "./within.js";

type Props = Record<string, unknown>;

/** The view as one root component: each layout wraps the next, the page ends the chain. */
export function rippleRoot(view: UiView): Component {
  const page = (props: Props) =>
    within(
      view.page.component,
      view.page.environment,
    )({
      ...props,
      slots: slotsOf(view.page.props.slots),
    });
  const chain = view.layouts.reduceRight(
    (inner, layout) => (props: Props) =>
      within(
        layout.component,
        layout.environment,
      )({
        ...props,
        slots: slotsOf(layout.props.slots),
        children: rippleElement(() => inner(props)),
      }),
    page,
  );
  return () => chain(view.page.props as unknown as Props) as Renderable | void;
}
