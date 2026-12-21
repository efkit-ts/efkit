import type { ModuleClass, ModuleUse } from "@efkit/core/contracts";
import type { Environment, UiModuleOptions, UiView } from "@efkit/ui-platform";
import type { Payload } from "@efkit/ui-platform/hydration";
import type { ComponentType } from "react";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { createRoutes, matchRoute, payloadId, readPlan, rootId } from "@efkit/ui-platform";
import { clientErrorView, clientView } from "@efkit/ui-platform/hydration";
import { Layer } from "effect";
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { mountUi } from "../../src/client/mount-ui.js";
import { LevelEnvironment } from "../../src/services/level-environment.js";
import { reactUiPlatform } from "../../src/services/react-renderer.js";

/** An environment that runs nothing: the server render of a test's page reads no service. */
const environment = {
  run: (work: () => unknown) => Promise.resolve(work()),
  resolve: () => undefined,
} as Environment;

/** What the server sends for a page: its route, what each `handle()` returned for its layouts, and its slots. */
export function payloadOf(path: string, layouts = 1, extra: Partial<Payload> = {}): Payload {
  return {
    path,
    params: {},
    data: undefined,
    parents: Array.from({ length: layouts }, () => undefined),
    context: { url: `http://localhost${path}`, query: {} },
    slots: {},
    ...extra,
  } as Payload;
}

/** Lets React flush its renders and effects. */
export const settle = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

/** Polls `read` until it returns a value, as the page reaches the state a test waits for; fails after `timeout`. */
export async function until<T>(read: () => T | undefined, timeout = 2000): Promise<T> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = read();
    if (value !== undefined) {
      return value;
    }
    if (Date.now() > deadline) {
      throw new Error("The page did not reach the expected state in time");
    }
    await settle(5);
  }
}

/** An element on the page for a component to render into. */
export function target(): HTMLElement {
  const element = document.createElement("div");
  document.body.append(element);
  return element;
}

/** Renders a component inside an environment, as the tree does for a level; returns what unmounts it. */
export function mount(
  component: ComponentType<never>,
  environment: Environment,
  target: HTMLElement,
  props: Record<string, unknown> = {},
): () => void {
  const root = createRoot(target);
  root.render(
    createElement(
      LevelEnvironment,
      { value: environment },
      createElement(component as ComponentType<Record<string, unknown>>, props),
    ),
  );
  return () => root.unmount();
}

/** The text of the first element a selector finds. */
export const text = (selector: string) => document.querySelector(selector)?.textContent ?? null;

/** Clicks a link or a button of the page, as a user's left click does. */
export function click(selector: string): void {
  document
    .querySelector(selector)!
    .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
}

/** Replaces the page with a document's content, as a browser that received it does. */
export function write(html: string): void {
  // The document keeps its listeners, as one page's do until the browser leaves it: React and the
  // router listen on the document once, and a browser would build a new document for the next page.
  document.documentElement.innerHTML = html.replace(/^.*?<html>/s, "").replace(/<\/html>\s*$/, "");
}

/** The view of a payload, as the server hands the page to the renderer: the browser's view, with the page's route. */
function viewOf(root: ModuleClass, payload: Payload): UiView {
  const graph = inspectModuleGraph(root, metadata.snapshot());
  const plan = readPlan(
    graph.uses.filter((use): use is ModuleUse<UiModuleOptions> =>
      Array.isArray((use.options as UiModuleOptions | undefined)?.routes),
    ),
    graph.metadata,
  );
  const match = matchRoute(createRoutes(plan.routes), payload.path);
  return payload.error
    ? clientErrorView(plan, root, { ...payload, error: payload.error }, environment)
    : { ...clientView(plan, match!, payload, environment), route: payload.path };
}

/** The document the server writes for a page: React's render, the payload in the head, the page in the root. */
export async function pageDocument(root: ModuleClass, payload: Payload): Promise<string> {
  const { head, body } = await reactUiPlatform().render(
    viewOf(root, payload),
    new AbortController().signal,
  );
  const json = JSON.stringify(payload).replaceAll("<", String.raw`\u003c`);
  return `<!doctype html><html><head>${head}<script id="${payloadId}" type="application/json">${json}</script></head><body><div id="${rootId}">${body}</div></body></html>`;
}

/** What puts the browser on a page: the payload the server sent, and how the browser loads. */
export interface OpenOptions {
  readonly payload: Payload;
  /** The address the browser is on; by default the payload's route. */
  readonly path?: string;
  /** Fetches the pages a navigation shows; by default a request that fails. */
  readonly fetch?: typeof globalThis.fetch;
  /** Shows a page by a full load; by default a record of the address, so no test leaves the page. */
  readonly fullLoad?: (target: URL) => void;
}

/** The root element of the page. */
export const page = (): HTMLElement => document.getElementById(rootId)!;

const loads: URL[] = [];

/**
 * Puts the browser on the page the server rendered for a payload, as the entry does in
 * production: the document is written, then hydrated with the application's module graph.
 * Returns what unmounts the page.
 */
export async function open(root: ModuleClass, options: OpenOptions): Promise<() => void> {
  history.replaceState(null, "", options.path ?? options.payload.path);
  write(await pageDocument(root, options.payload));
  return mountUi(root, {
    target: page(),
    layer: Layer.empty,
    ...(options.fetch ? { fetch: options.fetch } : {}),
    fullLoad:
      options.fullLoad ??
      ((target) => {
        loads.push(target);
      }),
  });
}

/** The addresses a full load was asked for since the last call. */
export const fullLoads = () => loads.splice(0);
