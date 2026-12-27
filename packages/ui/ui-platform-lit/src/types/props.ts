import type {
  ErrorPageProps as UiErrorPageProps,
  LayoutProps as UiLayoutProps,
  PageProps as UiPageProps,
  PageRouteProps as UiPageRouteProps,
  SlotProps as UiSlotProps,
} from "@efkit/ui-platform";
import type { Any as AnyRoute } from "effect/ui/Route";

/** What a Lit template can render: templates, primitives, nodes, iterables and nothing. */
type LitRenderable = unknown;

/** The slots of a host as Lit renders them: each a renderable to place where the host shows it. */
type SlotsOf<Names extends string> = { readonly [K in Names]: LitRenderable };

/** A page's component props, as Lit renders them. */
export type PageProps<
  Data = unknown,
  Slots extends string = never,
  Parents extends readonly unknown[] = [],
> = Omit<UiPageProps<Data, Slots, Parents>, "slots"> & { readonly slots: SlotsOf<Slots> };

/** A layout's component props, as Lit renders them. */
export type LayoutProps<
  Data = unknown,
  Slots extends string = never,
  Parents extends readonly unknown[] = [],
> = Omit<UiLayoutProps<Data, Slots, Parents>, "slots" | "children"> & {
  readonly children: LitRenderable;
  readonly slots: SlotsOf<Slots>;
};

/** A page's props when its route is an `effect/ui` `Route`. */
export type PageRouteProps<
  Route extends AnyRoute,
  Data = unknown,
  Slots extends string = never,
  Parents extends readonly unknown[] = [],
> = Omit<UiPageRouteProps<Route, Data, Slots, Parents>, "slots"> & {
  readonly slots: SlotsOf<Slots>;
};

/** A slot's component props: its own data, and the params of the page that hosts it. */
export type SlotProps<Data = unknown> = UiSlotProps<Data>;

/** An error page's component props: a page's usual props, and the status it shows. */
export type ErrorPageProps = Omit<UiErrorPageProps, "slots"> & {
  readonly slots: SlotsOf<never>;
};
