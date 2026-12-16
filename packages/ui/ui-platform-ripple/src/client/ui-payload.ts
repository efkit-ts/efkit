import type { PageContext } from "@efkit/ui-platform";
import type { Layer } from "effect";
import { payloadId } from "@efkit/ui-platform";

/** The host of a slot page: what it read of the route, and what its `load()` returned. */
interface HostPayload {
  readonly path: string;
  readonly params: Readonly<Record<string, string>>;
  readonly search?: Readonly<Record<string, unknown>>;
  readonly data?: unknown;
}

/** What the server rendered into the page: the route, its params, and what each `load()` returned. */
export interface Payload {
  readonly path: string;
  readonly params: Readonly<Record<string, string>>;
  /** What an `effect/ui` Route decoded from the query, when the page's route is one. */
  readonly search?: Readonly<Record<string, unknown>>;
  readonly data: unknown;
  /** The page that hosts the matched slot page; absent when the matched page is not a slot page or a layout hosts it. */
  readonly host?: HostPayload;
  /** The keys of the pages whose data the browser held, so the server did not load them again. */
  readonly reused?: readonly string[];
  /** The keys of the pages whose `load()` read the request: the browser must not hold them for the next one. */
  readonly volatile?: readonly string[];
  readonly parents: readonly unknown[];
  readonly context: PageContext;
  /** The names of each host's slots, the layouts outermost first, then the host of a slot page and the page, as the host declared them. */
  readonly slotNames?: readonly (readonly string[])[];
  /** What each slot's `load()` returned, by name. */
  readonly slots: Readonly<Record<string, unknown>>;
  /** Present on an error page: its status, and its place among the root's `@ErrorPage` declarations. */
  readonly error?: { readonly status: number; readonly page: number };
}

export interface HydrateOptions {
  readonly target: HTMLElement;
  readonly layer: Layer.Layer<never, unknown, never>;
  /** Fetches the pages a navigation shows; by default the browser's `fetch`. */
  readonly fetch?: typeof globalThis.fetch;
}

export function readUiPayload(target: ParentNode = document): Payload {
  const element = target.querySelector(`#${payloadId}`);
  if (!element?.textContent) {
    throw new Error("The page carries no Efkit UI payload");
  }
  return JSON.parse(element.textContent) as Payload;
}
