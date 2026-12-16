import type { UiView } from "@efkit/ui-platform";
import type { Component } from "ripple";
import {
  UNINITIALIZED,
  branch,
  destroy_block,
  render,
  render_tsrx_element,
  tracked,
} from "ripple/internal/client";
import type { Router } from "../services/ui-router.js";
import { rippleElement } from "../lib/ripple-element.js";
import { slotElement } from "../services/slot-element.js";
import { slotsOf } from "../services/slots-of.js";
import { RouterContext } from "../services/ui-router-context.js";
import { within } from "../services/within.js";

const RIPPLE_ELEMENT = Symbol.for("ripple.element");

/**
 * A children slot that follows `get()`, while the component around it stays mounted: the same
 * blocks the runtime's compiler emits for `{value}`, driven by what the route reads.
 */
function reactiveSlot(get: () => unknown): object {
  return {
    [RIPPLE_ELEMENT]: true,
    render(anchor: ChildNode, block: unknown) {
      let child: object | null = null;
      let last: unknown = UNINITIALIZED;
      render(() => {
        const next = get();
        if (next === last) {
          return;
        }
        last = next;
        if (child) {
          destroy_block(child);
          child = null;
        }
        child = branch(() => render_tsrx_element(next, anchor, block));
      });
    },
  };
}

/** The client's route: the view the browser is on, and the root that renders it. */
export interface MountedRoute {
  /** The view the browser is on. */
  readonly view: UiView;
  /** Moves to a view: every layout the two views share stays mounted; the rest is swapped. */
  set(view: UiView): void;
  /** The root component: the layouts outermost first, the page in the innermost slot. */
  root(router?: Router): Component;
}

/** Whether two loads are the same data: equal values, or the same JSON. */
const sameData = (a: unknown, b: unknown) =>
  Object.is(a, b) || JSON.stringify(a) === JSON.stringify(b);

/** What decides that a layout is the same one: its data, and which slots it is given. */
const given = (layout: UiView["layouts"][number]) => [
  layout.props.data,
  Object.keys(layout.props.slots),
];

const pageOf = (view: UiView) =>
  rippleElement(() =>
    within(
      view.page.component,
      view.page.environment,
    )({
      ...view.page.props,
      slots: slotsOf(view.page.props.slots),
    }),
  );

/**
 * A client route over views. The layouts of the first view are mounted once; a later view that
 * keeps a layout at the same depth keeps that instance, with its state and its queries, and only
 * what differs below it is swapped. A layout's props stay those of the view that mounted it, and it
 * starts again when its data, or which slots it is given, has changed. The data of a slot it keeps
 * is followed in place: that slot renders again, and the layout around it does not.
 */
export function mountedRoute(initial: UiView): MountedRoute {
  const current = tracked(initial);
  const levels = new Map<number, Map<unknown, object>>();
  /** The element of each slot of a layout, kept while its component and data are the same. */
  const slotCache = new Map<string, { data: string; component: unknown; element: object }>();
  const slotAt = (depth: number, name: string): object => {
    const slot = current.value.layouts[depth]?.props.slots[name];
    if (!slot) {
      return rippleElement(() => undefined);
    }
    const key = `${depth}:${name}`;
    const data = JSON.stringify(slot.props.data);
    const hit = slotCache.get(key);
    if (hit?.data === data && hit.component === slot.component) {
      return hit.element;
    }
    const element = slotElement(slot);
    slotCache.set(key, { data, component: slot.component, element });
    return element;
  };
  const level = (depth: number): unknown => {
    const view = current.value;
    const layout = view.layouts[depth];
    if (!layout) {
      return pageOf(view);
    }
    let byComponent = levels.get(depth);
    if (!byComponent) {
      byComponent = new Map();
      levels.set(depth, byComponent);
    }
    let element = byComponent.get(layout.component);
    if (!element) {
      element = rippleElement(() =>
        within(
          layout.component,
          layout.environment,
        )({
          ...layout.props,
          // Each slot follows its own data, so a new load renders the slot and not the layout again.
          slots: Object.fromEntries(
            Object.keys(layout.props.slots).map((name) => [
              name,
              reactiveSlot(() => slotAt(depth, name)),
            ]),
          ),
          children: reactiveSlot(() => level(depth + 1)),
        }),
      );
      byComponent.set(layout.component, element);
    }
    return element;
  };
  return {
    get view() {
      return current.value;
    },
    set(view: UiView) {
      // A layout keeps its state across a navigation, unless the data it was given has changed:
      // then it, and everything inside it, starts again with the new data.
      const before = current.value.layouts;
      const changed = view.layouts.findIndex((layout, depth) => {
        const mounted = before[depth];
        return (
          mounted !== undefined &&
          mounted.component === layout.component &&
          !sameData(given(mounted), given(layout))
        );
      });
      if (changed >= 0) {
        for (const depth of levels.keys()) {
          if (depth >= changed) {
            levels.delete(depth);
          }
        }
        for (const key of slotCache.keys()) {
          if (Number(key.split(":")[0]) >= changed) {
            slotCache.delete(key);
          }
        }
      }
      current.value = view;
    },
    root: (router) => () => {
      if (router) {
        RouterContext.set(router);
      }
      // Followed like the levels inside it, so a first layout that starts again is replaced.
      return reactiveSlot(() => level(0)) as never;
    },
  };
}
