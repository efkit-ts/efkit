import type {
  ErrorPageProps as UiErrorPageProps,
  LayoutProps as UiLayoutProps,
  PageProps as UiPageProps,
  PageRouteProps as UiPageRouteProps,
  SlotProps as UiSlotProps,
} from "@efkit/ui-platform";
import type { Any as AnyRoute } from "effect/ui/Route";
import type { ReactNode } from "react";

/** The slots of a host as React renders them: each a node to place where the host shows it. */
type SlotsOf<Names extends string> = { readonly [K in Names]: ReactNode };

/**
 * A page's component props, as React renders them: `params`, `data`, the layouts' `parents`,
 * `context`, the route's `search`, and the page's `slots` as nodes.
 */
export type PageProps<
  Data = unknown,
  Slots extends string = never,
  Parents extends readonly unknown[] = [],
> = Omit<UiPageProps<Data, Slots, Parents>, "slots"> & { readonly slots: SlotsOf<Slots> };

/**
 * A layout's component props, as React renders them: its own `data`, the outer layouts'
 * `parents`, the level inside it as `children`, and its `slots` as nodes.
 */
export type LayoutProps<
  Data = unknown,
  Slots extends string = never,
  Parents extends readonly unknown[] = [],
> = Omit<UiLayoutProps<Data, Slots, Parents>, "slots" | "children"> & {
  readonly children: ReactNode;
  readonly slots: SlotsOf<Slots>;
};

/** A page's props when its route is an `effect/ui` `Route`: `params` and `search` are what the route's Schemas decode. */
export type PageRouteProps<
  Route extends AnyRoute,
  Data = unknown,
  Slots extends string = never,
  Parents extends readonly unknown[] = [],
> = Omit<UiPageRouteProps<Route, Data, Slots, Parents>, "slots"> & {
  readonly slots: SlotsOf<Slots>;
};

/** A slot's component props: its own `data`, and the params of the page that hosts it. */
export type SlotProps<Data = unknown> = UiSlotProps<Data>;

/** An error page's component props: a page's usual props, and the status it shows. */
export type ErrorPageProps = Omit<UiErrorPageProps, "slots"> & { readonly slots: SlotsOf<never> };
