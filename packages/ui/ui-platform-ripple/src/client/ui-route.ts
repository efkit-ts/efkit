import type { UiSlotView, UiView, UiViewComponent } from "@efkit/ui-platform";
import type { Router } from "@efkit/ui-platform/router";
import type { Component } from "ripple";
import {
  UNINITIALIZED,
  branch,
  destroy_block,
  render,
  render_tsrx_element,
  tracked,
} from "ripple/internal/client";
import { isLazyProps } from "../lib/is-lazy-props.js";
import { rippleElement } from "../lib/ripple-element.js";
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
  /** Moves to a view: every level whose component is the same stays mounted; the rest is swapped. */
  set(view: UiView): void;
  /** The root component: the layouts outermost first, the page in the innermost `children`. */
  root(router?: Router): Component;
}

type Level = UiViewComponent & {
  readonly props: { readonly slots: Readonly<Record<string, UiSlotView>> } & Record<
    string,
    unknown
  >;
};

/** What a level is rendered from, outermost first: the layouts, then the page when there is one. */
const levelsOf = (view: UiView) =>
  [...view.layouts, ...(view.page ? [view.page] : [])] as readonly Level[];

/** The props a component may read, each followed in the current view. */
const followed = ["params", "search", "data", "parents", "context", "status"] as const;

/** What a component that cannot follow new props starts again for: any prop but its slots and children. */
const restartToken = ({ slots: _slots, children: _children, ...props }: Level["props"]) =>
  JSON.stringify(props);

/**
 * A client route over views. Each level of the route (a layout, the page) is mounted once for its
 * component at that depth, and stays mounted while a later view keeps that component there: its
 * state and its queries stay, and the props it reads are followed in place, so only what reads a
 * changed prop renders again. A component Efkit's Ripple plugin could not make follow its props
 * starts again when they differ. A slot page is the slot of its host's name, which follows the
 * route as the page does, and is empty when the route has no slot page. A `@Slot` is mounted like a
 * level: it reads its `data` and `params` in the current view, so new data updates what reads it.
 */
export function mountedRoute(initial: UiView): MountedRoute {
  const current = tracked(initial);
  const mounted = new Map<
    number,
    { component: unknown; token: string | undefined; element: object }
  >();
  const children = new Map<number, object>();
  /** The element of each slot of a level, kept while its component is the same and can follow its props. */
  const slotCache = new Map<
    string,
    { token: string | undefined; component: unknown; element: object }
  >();
  let slotPage: { component: unknown; token: string | undefined; element: object } | undefined;
  const levelAt = (depth: number) => levelsOf(current.value)[depth];
  /**
   * The slot of a level or of the slot page: an element mounted once for its component, which
   * reads its `data` and `params` in the current view, so a new count or detail updates what reads
   * it and nothing else. A slot whose component cannot follow its props starts again when its
   * data differs.
   */
  const slotAt = (scope: string, name: string, get: () => Level | undefined): object => {
    const slot = get()?.props.slots[name];
    if (!slot) {
      return rippleElement(() => undefined);
    }
    const key = `${scope}:${name}`;
    const token = isLazyProps(slot.component) ? undefined : JSON.stringify(slot.props.data);
    const hit = slotCache.get(key);
    if (hit && hit.token === token && hit.component === slot.component) {
      return hit.element;
    }
    const element = rippleElement(() => {
      const props: Record<string, unknown> = {};
      for (const prop of ["data", "params"] as const) {
        Object.defineProperty(props, prop, {
          enumerable: true,
          get: () => get()?.props.slots[name]?.props[prop],
        });
      }
      return within(slot.component, slot.environment)(props);
    });
    slotCache.set(key, { token, component: slot.component, element });
    return element;
  };
  /** The props of a component, each a getter over the route's current view. */
  const propsOf = (
    get: () => Level | undefined,
    scope: string,
    hostedSlots: () => Record<string, () => unknown>,
  ) => {
    const props: Record<string, unknown> = {};
    for (const key of followed) {
      Object.defineProperty(props, key, { enumerable: true, get: () => get()?.props[key] });
    }
    props.slots = new Proxy(
      Object.fromEntries(
        Object.keys(get()?.props.slots ?? {}).map((name) => [
          name,
          reactiveSlot(() => slotAt(scope, name, get)),
        ]),
      ),
      {
        get: (slots, name) => {
          const hosted = hostedSlots();
          return typeof name === "string" && name in hosted
            ? hosted[name]!()
            : Reflect.get(slots, name);
        },
        has: (slots, name) =>
          (typeof name === "string" && name in hostedSlots()) || Reflect.has(slots, name),
      },
    );
    return props;
  };
  /** The slot page, as the slot of its host: an element while the route has one, nothing otherwise. */
  const slottedElement = (): unknown => {
    const slotted = current.value.slotted;
    if (!slotted) {
      slotPage = undefined;
      return undefined;
    }
    const { component, environment } = slotted.page;
    const token = isLazyProps(component) ? undefined : restartToken(slotted.page.props);
    if (slotPage?.component === component && slotPage.token === token) {
      return slotPage.element;
    }
    const element = rippleElement(() =>
      within(
        component,
        environment,
      )(
        propsOf(
          () => current.value.slotted?.page,
          "slotted",
          () => ({}),
        ),
      ),
    );
    slotPage = { component, token, element };
    return element;
  };
  /** The slot page, when the level at `depth` is its host. */
  const hosted = (depth: number): Record<string, () => unknown> => {
    const name = current.value.slotted?.name;
    const hostDepth = current.value.slotted?.layout ?? current.value.layouts.length;
    return name !== undefined && depth === hostDepth ? { [name]: slottedElement } : {};
  };
  const dropFrom = (depth: number) => {
    for (const key of mounted.keys()) {
      if (key >= depth) {
        mounted.delete(key);
      }
    }
    for (const key of slotCache.keys()) {
      if (/^\d+:/.test(key) && Number(key.split(":")[0]) >= depth) {
        slotCache.delete(key);
      }
    }
  };
  const level = (depth: number): unknown => {
    const at = levelAt(depth);
    if (!at) {
      return rippleElement(() => undefined);
    }
    const child = levelAt(depth + 1) ? "+child" : "";
    const token = isLazyProps(at.component)
      ? undefined
      : `${restartToken(at.props)}${child}${Object.keys(hosted(depth)).join()}`;
    const kept = mounted.get(depth);
    if (kept?.component === at.component && kept.token === token) {
      return kept.element;
    }
    dropFrom(depth);
    const element = rippleElement(() => {
      const props = propsOf(
        () => levelAt(depth),
        String(depth),
        () => hosted(depth),
      );
      Object.defineProperty(props, "children", {
        enumerable: true,
        get: () => {
          if (!levelAt(depth + 1)) {
            return undefined;
          }
          let inner = children.get(depth);
          if (!inner) {
            inner = reactiveSlot(() => level(depth + 1));
            children.set(depth, inner);
          }
          return inner;
        },
      });
      return within(at.component, at.environment)(props);
    });
    mounted.set(depth, { component: at.component, token, element });
    return element;
  };
  return {
    get view() {
      return current.value;
    },
    set(view: UiView) {
      current.value = view;
    },
    root: (router) => () => {
      if (router) {
        RouterContext.set(router);
      }
      // Followed like the levels inside it, so a first level that starts again is replaced.
      return reactiveSlot(() => level(0)) as never;
    },
  };
}
