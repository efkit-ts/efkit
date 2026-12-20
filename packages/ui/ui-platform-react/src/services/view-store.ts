import type { UiView } from "@efkit/ui-platform";
import type { Level, Place, Slot, ViewStore } from "../types/view-store.js";

/** A descriptor with what it is kept by: its key and its component. */
interface Kept<Value> {
  readonly key: string;
  readonly component: unknown;
  readonly value: Value;
}

/** What a component reads of its level besides its slots and its children. */
function followed(props: Record<string, unknown>): Record<string, unknown> {
  const { slots: _slots, children: _children, ...own } = props;
  return own;
}

/** The layouts of a view, outermost first, then the page when the view has one. */
const levelsOf = (view: UiView) => [...view.layouts, ...(view.page ? [view.page] : [])];

/**
 * The view store: the one place the current view is read into the levels and slots the tree
 * renders. A reader gets the same descriptor while nothing it shows changed, which is what keeps
 * a shared layout from rendering again when only the page inside it moved.
 */
export function createViewStore(initial: UiView): ViewStore {
  let view = initial;
  const readers = new Set<() => void>();
  const levels = new Map<Place, Kept<Level>>();
  const slots = new Map<string, Kept<Slot>>();

  /** The page or layout at `place` of a view, or the slot page. */
  const levelOf = (current: UiView, place: Place) =>
    place === "slotted" ? current.slotted?.page : levelsOf(current)[place];

  /** What is kept for `id` when its key and component did not change; `made` otherwise, kept. */
  function keep<Value>(
    kept: Map<number | string, Kept<Value>>,
    id: number | string,
    key: string,
    component: unknown,
    made: () => Value,
  ): Value {
    const hit = kept.get(id);
    if (hit?.key === key && hit.component === component) {
      return hit.value;
    }
    const value = made();
    kept.set(id, { key, component, value });
    return value;
  }

  return {
    get view() {
      return view;
    },
    set(next) {
      if (next === view) {
        return;
      }
      view = next;
      for (const reader of readers) {
        reader();
      }
    },
    subscribe(reader) {
      readers.add(reader);
      return () => {
        readers.delete(reader);
      };
    },
    level(place) {
      const source = levelOf(view, place);
      if (!source) {
        levels.delete(place);
        return undefined;
      }
      const props = source.props as Record<string, unknown>;
      const declared = Object.keys((props.slots ?? {}) as object).sort((a, b) =>
        a.localeCompare(b),
      );
      // A slot page fills the slot of its host under its name, in place of a `@Slot` of that name.
      const hosted =
        view.slotted !== undefined &&
        place !== "slotted" &&
        (view.slotted.layout ?? view.layouts.length) === place
          ? view.slotted.name
          : undefined;
      const filled =
        hosted !== undefined && !declared.includes(hosted) ? [...declared, hosted] : declared;
      const child = place !== "slotted" && levelOf(view, place + 1) !== undefined;
      const key = JSON.stringify([followed(props), filled, hosted ?? null, child]);
      return keep(levels, place, key, source.component, () => ({
        component: source.component,
        environment: source.environment,
        props: followed(props),
        slots: filled,
        ...(hosted === undefined ? {} : { slotted: hosted }),
        child,
      }));
    },
    slot(place, name) {
      const host = levelOf(view, place);
      const source = (host?.props.slots as Record<string, Slot | undefined> | undefined)?.[name];
      if (!source) {
        slots.delete(`${place}:${name}`);
        return undefined;
      }
      return keep(
        slots,
        `${place}:${name}`,
        JSON.stringify(source.props),
        source.component,
        () => source,
      );
    },
  };
}
