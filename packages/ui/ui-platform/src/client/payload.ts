import type { Layer } from "effect";
import type { PageContext } from "../types/ui.js";
import { payloadId } from "../lib/ui-payload-id.js";

/** The page behind a slot page: what it read of the route, and what its `handle()` returned. */
interface LevelPayload {
  readonly path: string;
  /** Its address, path and query: the one the browser showed it at, or the slot page's prefix. */
  readonly address: string;
  readonly params: Readonly<Record<string, string>>;
  readonly search?: Readonly<Record<string, unknown>>;
  readonly data?: unknown;
}

/** What the server rendered into the page: the route, its params, and what each `handle()` returned. */
export interface Payload {
  readonly path: string;
  readonly params: Readonly<Record<string, string>>;
  /** What an `effect/ui` Route decoded from the query, when the page's route is one. */
  readonly search?: Readonly<Record<string, unknown>>;
  readonly data: unknown;
  /** The page behind the matched slot page; absent when the matched page is not a slot page, or none is behind it. */
  readonly background?: LevelPayload;
  /** The shape of the server's plan: a browser whose own differs shows the page by a full load. */
  readonly plan?: string;
  /** The keys of the pages whose data the browser held, so the server left it out. */
  readonly reused?: readonly string[];
  /** The paths of the layouts whose data the browser held under the same validator. */
  readonly sameLayouts?: readonly string[];
  /** The keys of the pages whose `handle()` read the request: the browser must not hold them for the next one. */
  readonly volatile?: readonly string[];
  readonly parents: readonly unknown[];
  readonly context: PageContext;
  /** What each `@Slot`'s `handle()` returned, by name. */
  readonly slots: Readonly<Record<string, unknown>>;
  /** Present on an error page: its status, and its place among the root's `@ErrorPage` declarations. */
  readonly error?: { readonly status: number; readonly page: number };
}

export interface HydrateOptions {
  readonly target: HTMLElement;
  readonly layer: Layer.Layer<never, unknown, never>;
  /** Fetches the pages a navigation shows; by default the browser's `fetch`. */
  readonly fetch?: typeof globalThis.fetch;
  /** Shows a page by a full load; by default the window's `location.assign`. */
  readonly fullLoad?: (target: URL) => void;
  /** Called once with the router, for what needs to move the page from outside a component. */
  readonly onRouter?: (router: { refresh(): Promise<void> }) => void;
}

export function readUiPayload(target: ParentNode = document): Payload {
  const element = target.querySelector(`#${payloadId}`);
  if (!element?.textContent) {
    throw new Error("The page carries no Efkit UI payload");
  }
  return JSON.parse(element.textContent) as Payload;
}
