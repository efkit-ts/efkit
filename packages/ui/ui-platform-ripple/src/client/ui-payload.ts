import type { UiPageContext } from "@efkit/ui-platform";
import type { Layer } from "effect";
import { uiPayloadId } from "@efkit/ui-platform";

/** What the server rendered into the page: the route, its params, and what each `load()` returned. */
export interface UiPayload {
  readonly path: string;
  readonly params: Readonly<Record<string, string>>;
  /** What an `effect/ui` Route decoded from the query, when the page's route is one. */
  readonly search?: Readonly<Record<string, unknown>>;
  readonly data: unknown;
  readonly parents: readonly unknown[];
  readonly context: UiPageContext;
  /** The names of each host's slots, the layouts outermost first and then the page, as the host declared them. */
  readonly slotNames?: readonly (readonly string[])[];
  /** What each slot's `load()` returned, by name. */
  readonly slots: Readonly<Record<string, unknown>>;
  /** Present on an error page: its status, and its place among the root's `@ErrorPage` declarations. */
  readonly error?: { readonly status: number; readonly page: number };
}

export interface HydrateUiOptions {
  readonly target: HTMLElement;
  readonly layer: Layer.Layer<never, unknown, never>;
  /** Fetches the pages a navigation shows; by default the browser's `fetch`. */
  readonly fetch?: typeof globalThis.fetch;
}

export function readUiPayload(target: ParentNode = document): UiPayload {
  const element = target.querySelector(`#${uiPayloadId}`);
  if (!element?.textContent) {
    throw new Error("The page carries no Efkit UI payload");
  }
  return JSON.parse(element.textContent) as UiPayload;
}
