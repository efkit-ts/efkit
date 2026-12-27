import type {
  Environment,
  UiPageView,
  UiSlotView,
  UiView,
  UiViewComponent,
} from "@efkit/ui-platform";
import { html as litHtml, LitElement, type TemplateResult } from "lit";
import type { ElementLevel } from "../types/level.js";
import type { RouterHost } from "../types/router-host.js";

type LevelSource = UiViewComponent & {
  readonly props: Record<string, unknown>;
};

export interface ViewRenderContext {
  readonly server: boolean;
  readonly routerHost: RouterHost;
}

const templateStrings = new Map<string, TemplateStringsArray>();
const generatedTags = new WeakMap<object, string>();

function isLitElement(
  component: unknown,
): component is abstract new (...args: never[]) => LitElement {
  if (typeof component !== "function") {
    return false;
  }
  const ctor = component as { prototype?: unknown; _$litElement$?: boolean };
  return (
    ctor.prototype instanceof LitElement || ctor._$litElement$ === true || component === LitElement
  );
}

function tagNameOf(ctor: abstract new (...args: never[]) => LitElement): string {
  const registry = globalThis.customElements;
  if (!registry) {
    throw new Error("LitElement components need a customElements registry");
  }
  const known = registry.getName?.(ctor as unknown as CustomElementConstructor) ?? null;
  if (known) {
    return known;
  }
  const cached = generatedTags.get(ctor);
  if (cached) {
    return cached;
  }
  const declared = (ctor as unknown as { tagName?: unknown }).tagName;
  let name =
    typeof declared === "string" && declared.includes("-")
      ? declared
      : `efkit-${(ctor.name || "element").toLowerCase().replace(/[^a-z0-9-]/g, "-")}`;
  if (!name.includes("-")) {
    name = `efkit-${name}`;
  }
  const base = name;
  let suffix = 0;
  while (registry.get(name) !== undefined && registry.get(name) !== (ctor as never)) {
    suffix += 1;
    name = `${base}-${suffix}`;
  }
  if (registry.get(name) === undefined) {
    registry.define(name, ctor as unknown as CustomElementConstructor);
  }
  generatedTags.set(ctor, name);
  return name;
}

function elementTemplate(tag: string, props: Record<string, unknown>): TemplateResult {
  const entries = Object.entries(props);
  const key = `${tag}|${entries.map(([name]) => name).join(",")}`;
  let strings = templateStrings.get(key);
  if (!strings) {
    const chunks: string[] = [`<${tag}`];
    for (const _entry of entries) {
      chunks[chunks.length - 1] += " ." + _entry[0] + "=";
      chunks.push("");
    }
    chunks[chunks.length - 1] += `></${tag}>`;
    strings = Object.assign(chunks, { raw: chunks }) as unknown as TemplateStringsArray;
    templateStrings.set(key, strings);
  }
  const values = entries.map(([, value]) => value);
  return litHtml(strings, ...values);
}

function ownProps(
  props: Record<string, unknown>,
  slots: Record<string, unknown>,
  children: unknown,
  hasChildren: boolean,
): Record<string, unknown> {
  const own: Record<string, unknown> = {};
  for (const key in props) {
    if (key !== "slots" && key !== "children") {
      own[key] = props[key];
    }
  }
  own.slots = slots;
  if (hasChildren) {
    own.children = children;
  }
  return own;
}

/**
 * Builds the Lit template for a UI view. Functional components are plain templates; LitElement
 * classes render as custom elements with their props and internal level bound.
 */
export const viewTemplate = {
  build(view: UiView, context: ViewRenderContext): unknown {
    const renderComponent = (
      source: { readonly component: unknown; readonly environment: Environment },
      props: Record<string, unknown>,
    ): unknown => {
      const component = source.component;
      if (isLitElement(component)) {
        const tag = tagNameOf(component);
        const level: ElementLevel = {
          environment: source.environment,
          routerHost: context.routerHost,
          server: context.server,
        };
        const elementProps: Record<string, unknown> = { ...props, __efkitLevel: level };
        return elementTemplate(tag, elementProps);
      }
      return (component as (input: Record<string, unknown>) => unknown)(props);
    };

    const slotsOf = (
      source: LevelSource,
      hosted: string | undefined,
      hostedValue: unknown,
    ): Record<string, unknown> => {
      const sourceSlots = (source.props.slots ?? {}) as Readonly<Record<string, UiSlotView>>;
      const names = Object.keys(sourceSlots).sort((a, b) => a.localeCompare(b));
      const slots: Record<string, unknown> = {};
      for (const name of names) {
        if (name === hosted) {
          slots[name] = hostedValue;
          continue;
        }
        const slot = sourceSlots[name]!;
        slots[name] = renderComponent(slot, slot.props as unknown as Record<string, unknown>);
      }
      if (hosted !== undefined && !Object.prototype.hasOwnProperty.call(slots, hosted)) {
        slots[hosted] = hostedValue;
      }
      return slots;
    };

    const renderPage = (page: UiPageView): unknown => {
      const slots = slotsOf(page as unknown as LevelSource, undefined, undefined);
      const props = ownProps(page.props as Record<string, unknown>, slots, undefined, false);
      return renderComponent(page, props);
    };

    const slottedValue = view.slotted ? renderPage(view.slotted.page) : undefined;

    const renderLevel = (depth: number): unknown => {
      const source: LevelSource | undefined =
        depth < view.layouts.length
          ? (view.layouts[depth] as unknown as LevelSource)
          : depth === view.layouts.length
            ? (view.page as unknown as LevelSource | undefined)
            : undefined;
      if (!source) {
        return undefined;
      }
      const hosted =
        view.slotted !== undefined && (view.slotted.layout ?? view.layouts.length) === depth
          ? view.slotted.name
          : undefined;
      const slots = slotsOf(source, hosted, slottedValue);
      const children = depth < view.layouts.length ? renderLevel(depth + 1) : undefined;
      const hasChildren = depth < view.layouts.length;
      const props = ownProps(source.props, slots, children, hasChildren);
      return renderComponent(source, props);
    };

    return renderLevel(0);
  },
};
