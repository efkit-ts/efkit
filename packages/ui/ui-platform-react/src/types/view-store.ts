import type { Environment, UiComponent, UiSlotView, UiView } from "@efkit/ui-platform";

/** Where a level of a view sits: a layout's or the page's depth, or the slot page. */
export type Place = number | "slotted";

/**
 * What a page or layout is rendered from. The store keeps the same `Level` while the component
 * and what it reads are equal, so a level renders again only for what it reads.
 */
export interface Level {
  readonly component: UiComponent;
  readonly environment: Environment;
  /** The component's own props: `data`, `params`, `search`, `parents`, `context` and `status`. */
  readonly props: Record<string, unknown>;
  /** The names of the slots that hold something, the slot page's name included where this level hosts it. */
  readonly slots: readonly string[];
  /** The name of the slot the slot page fills, when this level hosts it. */
  readonly slotted?: string;
  /** Whether a level renders inside this one: the page under a layout, or a layout under a layout. */
  readonly child: boolean;
}

/** What a slot is rendered from: its component, the environment of the module that owns it, and its props. */
export type Slot = UiSlotView;

/**
 * The view a page shows. The server creates one per request and never sets it; the browser sets
 * it on each navigation, and each level and slot reads its own slice.
 */
export interface ViewStore {
  /** The view now. */
  readonly view: UiView;
  /** Shows another view: every reader of a level or slot that changed is told. */
  set(this: void, view: UiView): void;
  /** Adds a reader that `set` tells; returns what removes it. */
  subscribe(this: void, reader: () => void): () => void;
  /**
   * The level at `place`, or `undefined` when the view has none there. The same object while
   * its component, its props, its filled slots and whether it has a level inside it are equal.
   */
  level(this: void, place: Place): Level | undefined;
  /**
   * The slot `name` of the level at `place`, or `undefined` when nothing fills it. The same
   * object while its component and its props are equal.
   */
  slot(this: void, place: Place, name: string): Slot | undefined;
}
