import "./hydrate-support.js";
import type { ModuleClass, ModuleUse } from "@efkit/core/contracts";
import type { Layer } from "effect";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { createRoutes, matchRoute, readPlan, type UiModuleOptions } from "@efkit/ui-platform";
import {
  clientErrorView,
  clientView,
  createClientEnvironment,
  readUiPayload,
} from "@efkit/ui-platform/hydration";
import { createUiRouter } from "@efkit/ui-platform/router";
import { hydrate } from "@lit-labs/ssr-client";
import { ContextRoot } from "@lit/context";
import { render } from "lit";
import { createCells } from "../services/cells.js";
import { hookRuntime } from "../services/hook-runtime.js";
import { defineLevelElement } from "../services/level-element.js";
import { LitUiEnvironment } from "../services/lit-environment.js";
import { viewTemplate, type ViewRenderContext } from "../services/view-template.js";
import { installLitHooks } from "./install-hooks.js";
import { pageRefresh } from "./page-refresh.js";
import { streamElement } from "./stream-element.js";

/** What mounting a page takes: where the server rendered it, the browser's services, and the ways of the router. */
export interface MountOptions {
  readonly target: HTMLElement;
  readonly layer: Layer.Layer<never, unknown, never>;
  readonly fetch?: typeof globalThis.fetch;
  readonly fullLoad?: (target: URL) => void;
  readonly onRouter?: (router: { refresh(): Promise<void> }) => void;
}

function polyfillShadowDom(root: ParentNode): void {
  if (typeof HTMLElement !== "function") {
    return;
  }
  const visit = (parent: ParentNode) => {
    const templates = Array.from(parent.querySelectorAll("template[shadowrootmode]"));
    for (const template of templates) {
      const host = template.parentElement as (HTMLElement & { shadowRoot?: ShadowRoot }) | null;
      if (!host || host.shadowRoot) {
        continue;
      }
      const mode = (template.getAttribute("shadowrootmode") ?? "open") as ShadowRootMode;
      try {
        const shadow = host.attachShadow({ mode });
        shadow.appendChild((template as HTMLTemplateElement).content);
        template.remove();
        visit(shadow);
      } catch {
        // The browser already attached the declarative shadow root.
      }
    }
  };
  visit(root);
  const templates = Array.from(root.querySelectorAll("template")) as HTMLTemplateElement[];
  for (const template of templates) {
    visit(template.content);
  }
}

function hoistHead(root: HTMLElement, doc: Document, managed: Element[]): Element[] {
  for (const element of managed) {
    element.remove();
  }
  const tags = Array.from(root.querySelectorAll("title, meta, link")).filter((element) => {
    if (element.tagName.toLowerCase() !== "link") {
      return true;
    }
    const rel = element.getAttribute("rel") ?? "";
    return rel !== "stylesheet" && rel !== "modulepreload" && rel !== "preload";
  });
  for (const tag of tags) {
    doc.head.appendChild(tag);
  }
  return tags;
}

export async function mountUi(root: ModuleClass, options: MountOptions): Promise<() => void> {
  installLitHooks();
  defineLevelElement();
  streamElement.define();
  polyfillShadowDom(options.target);
  const contextRoot = new ContextRoot();
  contextRoot.attach(options.target);
  const doc = options.target.ownerDocument;
  const payload = readUiPayload(doc);
  const graph = inspectModuleGraph(root, metadata.snapshot());
  const plan = readPlan(
    graph.uses.filter((use): use is ModuleUse<UiModuleOptions> =>
      Array.isArray((use.options as UiModuleOptions | undefined)?.routes),
    ),
    graph.metadata,
  );
  const match = matchRoute(createRoutes(plan.routes), payload.path);
  if (!match && !payload.error) {
    throw new Error(`No page matches ${payload.path}`);
  }
  const environment = await createClientEnvironment(options.layer);
  const initialView = payload.error
    ? clientErrorView(plan, root, { ...payload, error: payload.error }, environment)
    : clientView(plan, match!, payload, environment);
  let currentView = initialView;
  const cells = createCells();
  let scheduled = false;
  let disposed = false;
  let stopCells: (() => void) | undefined;
  const context: ViewRenderContext = {
    server: false,
    schedule: () => scheduleRender(),
    routerHost: undefined as never,
    hosts: new Map(),
  };
  const router = createUiRouter({
    plan,
    route: {
      set(next) {
        currentView = next;
        scheduleRender();
      },
    },
    cell: cells.cell,
    environment,
    initial: payload,
    window: (doc.defaultView ?? window) as Window & typeof globalThis,
    fetch: options.fetch,
    fullLoad: options.fullLoad,
  });
  const routerHost = { router, cells };
  (context as { routerHost: unknown }).routerHost = routerHost;
  LitUiEnvironment.setClient({ environment, routerHost });
  let managedHead: Element[] = Array.from(doc.head.querySelectorAll("title, meta, link")).filter(
    (element) => {
      if (element.tagName.toLowerCase() !== "link") {
        return true;
      }
      const rel = element.getAttribute("rel") ?? "";
      return rel !== "stylesheet" && rel !== "modulepreload" && rel !== "preload";
    },
  );
  let hydrated = false;
  function renderNow(): void {
    if (disposed) {
      return;
    }
    const template = viewTemplate.build(currentView, context);
    if (!hydrated && options.target.innerHTML.includes("<!--lit-part")) {
      hydrate(template as never, options.target);
      hydrated = true;
    } else {
      render(template as never, options.target);
      hydrated = true;
    }
    viewTemplate.commit(context);
    managedHead = hoistHead(options.target, doc, managedHead);
  }
  function scheduleRender(): void {
    if (scheduled || disposed) {
      return;
    }
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      renderNow();
    });
  }
  renderNow();
  stopCells = cells.subscribe(scheduleRender);
  options.onRouter?.(router);
  const forget = pageRefresh.track(() => router.refresh());
  return () => {
    if (disposed) {
      return;
    }
    disposed = true;
    LitUiEnvironment.setClient(undefined);
    contextRoot.detach(options.target);
    forget();
    stopCells?.();
    router.dispose();
    for (const host of context.hosts.values()) {
      hookRuntime.cleanup(host);
    }
    context.hosts.clear();
    render(null as never, options.target);
    void environment.dispose();
  };
}
