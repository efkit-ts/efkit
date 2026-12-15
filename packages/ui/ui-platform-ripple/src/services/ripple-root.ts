import type { UiView } from "@efkit/ui-platform";
import type { Component, Renderable } from "ripple";
import { rippleElement } from "../lib/ripple-element.js";
import { RippleUiEnvironment } from "./ripple-environment.js";

type Props = Record<string, unknown>;

/** Wraps a component so it and everything below it read `environment`. */
function within(
  component: UiView["page"]["component"],
  environment: UiView["page"]["environment"],
) {
  return (props: Props) => {
    RippleUiEnvironment.set(environment);
    return component(props as never);
  };
}

/** The view as one root component: each layout wraps the next, the page ends the chain. */
export function rippleRoot(view: UiView): Component {
  const chain = view.layouts.reduceRight(
    (inner, { component, environment }) =>
      (props: Props) =>
        within(
          component,
          environment,
        )({
          ...props,
          children: rippleElement(() => inner(props)),
        }),
    (props: Props) => within(view.page.component, view.page.environment)(props),
  );
  return () => chain(view.page.props as unknown as Props) as Renderable | void;
}
