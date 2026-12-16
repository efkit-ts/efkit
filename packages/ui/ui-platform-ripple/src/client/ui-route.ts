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

/** Whether two loads of a layout are the same data: equal values, or the same JSON. */
const sameData = (a: unknown, b: unknown) =>
  Object.is(a, b) || JSON.stringify(a) === JSON.stringify(b);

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
 * what differs below it is swapped. A layout's props stay those of the view that mounted it.
 */
export function mountedRoute(initial: UiView): MountedRoute {
  const current = tracked(initial);
  const levels = new Map<number, Map<unknown, object>>();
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
          slots: slotsOf(layout.props.slots),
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
          !sameData(mounted.props.data, layout.props.data)
        );
      });
      if (changed >= 0) {
        for (const depth of levels.keys()) {
          if (depth >= changed) {
            levels.delete(depth);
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
