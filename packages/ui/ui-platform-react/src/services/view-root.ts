import type { ComponentType, ReactNode } from "react";
import { createElement, memo, useState, useSyncExternalStore } from "react";
import type { Level, Place, Slot, ViewStore } from "../types/view-store.js";
import { LevelEnvironment } from "./level-environment.js";

/** A page, layout or slot component as React renders it: the runtime hands it its props. */
type Component = ComponentType<Record<string, unknown>>;

/**
 * The view as one tree, on the server and in the browser: each layout wraps the level inside it,
 * the page ends the chain, and a slot page is the slot of its host. Every level and every slot
 * reads its own slice of the store, so a navigation renders what changed and leaves the rest,
 * with its state, as it is.
 */
export function ViewRoot({ store }: { readonly store: ViewStore }): ReactNode {
  return createElement(LevelAt, { store, place: 0 });
}

/**
 * Reads one level of the view, and renders it again only when what it reads changed. The slot
 * page's element keeps its last page once the slot closes, so a host that holds it can animate it
 * out.
 */
function LevelAt({
  store,
  place,
}: {
  readonly store: ViewStore;
  readonly place: Place;
}): ReactNode {
  // The server renders one view and never sets it, so it reads the same snapshot as the browser.
  const read = () => store.level(place);
  const level = useSyncExternalStore(store.subscribe, read, read);
  const [last, setLast] = useState(level);
  if (level && level !== last) {
    setLast(level);
  }
  const shown = level ?? (place === "slotted" ? last : undefined);
  return shown ? createElement(LevelView, { store, place, level: shown }) : null;
}

const LevelView = memo(function LevelView({
  store,
  place,
  level,
}: {
  readonly store: ViewStore;
  readonly place: Place;
  readonly level: Level;
}): ReactNode {
  const slots: Record<string, ReactNode> = {};
  for (const name of level.slots) {
    // The slot page is a level of its own, read by the slot of its host.
    slots[name] =
      name === level.slotted
        ? createElement(LevelAt, { key: name, store, place: "slotted" })
        : createElement(SlotAt, { key: name, store, place, name });
  }
  const children =
    level.child && place !== "slotted"
      ? createElement(LevelAt, { store, place: place + 1 })
      : undefined;
  return createElement(
    LevelEnvironment,
    { value: level.environment },
    createElement(level.component as Component, { ...level.props, slots }, children),
  );
});

/** Reads one slot of a level, and renders it again only when its component or its data changed. */
function SlotAt({
  store,
  place,
  name,
}: {
  readonly store: ViewStore;
  readonly place: Place;
  readonly name: string;
}): ReactNode {
  const read = () => store.slot(place, name);
  const slot = useSyncExternalStore(store.subscribe, read, read);
  return slot ? createElement(SlotView, { slot }) : null;
}

const SlotView = memo(function SlotView({ slot }: { readonly slot: Slot }): ReactNode {
  return createElement(
    LevelEnvironment,
    { value: slot.environment },
    createElement(slot.component as Component, slot.props as unknown as Record<string, unknown>),
  );
});
