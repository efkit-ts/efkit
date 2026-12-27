import type { DialogProps } from "@efkit/ui/dialog";
import { hookRuntime } from "@efkit/ui-platform-lit/hooks";
import { DialogStore, shownDialog } from "@efkit/ui/dialog";
import { LitElement, nothing } from "lit";
import type { DialogHostProps } from "./types.js";
import { useService } from "../services/use-service.js";
import { useSubscriptionRef } from "../services/use-subscription-ref.js";
import { dialogOptions } from "./dialog-options.js";
import { NativeDialog } from "./native-dialog.js";

type View = DialogHostProps["view"] & {};

const viewTags = new WeakMap<object, string>();

function isLitElementView(view: unknown): view is abstract new (...args: never[]) => LitElement {
  if (typeof view !== "function") {
    return false;
  }
  const ctor = view as { prototype?: unknown; _$litElement$?: boolean };
  return ctor.prototype instanceof LitElement || ctor._$litElement$ === true;
}

function tagNameOf(ctor: abstract new (...args: never[]) => LitElement): string {
  const registry = globalThis.customElements;
  const known = registry?.getName?.(ctor as unknown as CustomElementConstructor) ?? null;
  if (known) {
    return known;
  }
  const cached = viewTags.get(ctor);
  if (cached) {
    return cached;
  }
  const base = `efkit-dialog-view-${(ctor.name || "view").toLowerCase().replace(/[^a-z0-9-]/g, "-")}`;
  let name = base;
  let suffix = 0;
  while (registry?.get(name) !== undefined && registry.get(name) !== (ctor as never)) {
    suffix += 1;
    name = `${base}-${suffix}`;
  }
  if (registry && registry.get(name) === undefined) {
    registry.define(name, ctor as unknown as CustomElementConstructor);
  }
  viewTags.set(ctor, name);
  return name;
}

function renderView(view: NonNullable<View>, props: Readonly<DialogProps>): unknown {
  if (isLitElementView(view)) {
    const element = document.createElement(tagNameOf(view));
    for (const [name, value] of Object.entries(props)) {
      if (name === "title" && value === undefined) {
        (element as HTMLElement).title = "";
      } else {
        (element as unknown as Record<string, unknown>)[name] = value;
      }
    }
    return element;
  }
  return (view as (props: Readonly<DialogProps>) => unknown)(props);
}

/** The dialogs' host: draws the shown dialog over the page, or uses the browser by default. */
export function DialogHost({ view, options }: DialogHostProps) {
  const service = useService(DialogStore);
  const state = useSubscriptionRef(service?.state);
  const title = options?.title;
  const submitLabel = options?.submitLabel;
  const cancelLabel = options?.cancelLabel;
  hookRuntime.useEffect(() => {
    if (!service) {
      return;
    }
    if (view === undefined && service.state.value.context !== undefined) {
      return;
    }
    return service.render(
      (view ?? NativeDialog) as never,
      dialogOptions(title, submitLabel, cancelLabel),
    );
  }, [service, view, title, submitLabel, cancelLabel]);
  const shown = service && state ? shownDialog(service, state) : undefined;
  if (!shown || typeof document === "undefined") {
    return nothing;
  }
  const View = ((state?.context?.view as View | undefined) ??
    view ??
    NativeDialog) as NonNullable<View>;
  return renderView(View, shown);
}
