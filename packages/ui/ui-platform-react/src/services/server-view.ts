import type { UiPageView, UiSlotView, UiView } from "@efkit/ui-platform";
import { createElement, type ReactNode } from "react";
import { LevelEnvironment } from "./level-environment.js";

type LayoutView = UiView["layouts"][number];
type LevelSource = UiPageView | LayoutView;

function slotsOf(
  source: LevelSource,
  hosted: string | undefined,
  slotted: ReactNode,
): Record<string, ReactNode> {
  const sourceSlots = (source.props.slots ?? {}) as Readonly<Record<string, UiSlotView>>;
  const names = Object.keys(sourceSlots).sort((a, b) => a.localeCompare(b));
  const slots: Record<string, ReactNode> = {};
  for (const name of names) {
    if (name === hosted) {
      slots[name] = slotted;
      continue;
    }
    const slot = sourceSlots[name]!;
    slots[name] = createElement(
      LevelEnvironment,
      { value: slot.environment },
      createElement(slot.component as never, slot.props as never),
    );
  }
  if (hosted !== undefined && !Object.prototype.hasOwnProperty.call(slots, hosted)) {
    slots[hosted] = slotted;
  }
  return slots;
}

function ownProps(
  props: Record<string, unknown>,
  slots: Record<string, ReactNode>,
): Record<string, unknown> {
  const own: Record<string, unknown> = {};
  for (const key in props) {
    if (key !== "slots" && key !== "children") {
      own[key] = props[key];
    }
  }
  own.slots = slots;
  return own;
}

function renderLevel(
  source: LevelSource,
  place: number | "slotted",
  view: UiView,
  slotted: ReactNode,
  child: ReactNode,
): ReactNode {
  const hosted =
    place !== "slotted" &&
    view.slotted !== undefined &&
    (view.slotted.layout ?? view.layouts.length) === place
      ? view.slotted.name
      : undefined;
  const slots = slotsOf(source, hosted, slotted);
  const props = ownProps(source.props as Record<string, unknown>, slots);
  return createElement(
    LevelEnvironment,
    { value: source.environment },
    createElement(source.component as never, props, child),
  );
}

/**
 * The view as a static React tree for the server render: the same elements, contexts and props
 * the browser's store-backed tree renders, without store subscriptions or snapshot keys.
 */
export function ServerViewRoot({ view }: { readonly view: UiView }): ReactNode {
  const slotted = view.slotted
    ? renderLevel(view.slotted.page, "slotted", view, undefined, undefined)
    : undefined;
  let inner = view.page
    ? renderLevel(view.page, view.layouts.length, view, slotted, undefined)
    : undefined;
  for (let index = view.layouts.length - 1; index >= 0; index -= 1) {
    inner = renderLevel(view.layouts[index]!, index, view, slotted, inner);
  }
  return inner ?? null;
}
