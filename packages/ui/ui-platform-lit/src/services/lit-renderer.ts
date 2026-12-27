import type {
  ServerFunctions,
  UiDocument,
  UiPlatformContract,
  UiStream,
  UiStreamTemplate,
  UiView,
} from "@efkit/ui-platform";
import { serverFunctionRegistry } from "@efkit/ui-platform";
import { serverRouter } from "@efkit/ui-platform/router";
import { createCells } from "./cells.js";
import { hookRuntime } from "./hook-runtime.js";
import { defineLevelElement } from "./level-element.js";
import { viewTemplate, type ViewRenderContext } from "./view-template.js";

/** What the Lit platform takes, beside the server functions the build registered. */
export interface LitUiPlatformOptions {
  readonly streaming?: boolean;
  readonly serverFunctions?: ServerFunctions;
}

const encoder = new TextEncoder();
const headTag = /<title\b[^>]*>[\s\S]*?<\/title>|<(?:meta|link)\b[^>]*>/gi;

interface SsrRuntime {
  readonly render: (value: unknown, info?: unknown) => Iterable<unknown>;
  readonly renderers: unknown[];
}

let ssrRuntime: Promise<SsrRuntime> | undefined;

function ensureStreamElement(): void {
  const registry = globalThis.customElements;
  if (registry && registry.get("efkit-stream") === undefined) {
    registry.define(
      "efkit-stream",
      class extends (globalThis.HTMLElement ?? class {}) {} as CustomElementConstructor,
    );
  }
}

function loadSsr(): Promise<SsrRuntime> {
  return (ssrRuntime ??= (async () => {
    const ssr = await import("@lit-labs/ssr");
    const { renderValue } = await import("@lit-labs/ssr/lib/render-value.js");
    ensureStreamElement();
    defineLevelElement();
    const { ElementRenderer, LitElementRenderer, render } = ssr;
    class StreamRenderer extends ElementRenderer {
      promise: Promise<unknown> | undefined;
      fallback: unknown;
      static override matchesClass(_ctor: typeof HTMLElement, tagName: string): boolean {
        return tagName === "efkit-stream";
      }
      override setProperty(name: string, value: unknown): void {
        if (name === "promise") {
          this.promise = value as Promise<unknown>;
        } else if (name === "fallback") {
          this.fallback = value;
        }
      }
      override renderShadow(renderInfo: Parameters<typeof renderValue>[1]) {
        return [
          () => renderValue(this.fallback, renderInfo),
          () => (this.promise ? this.promise.then((value) => renderValue(value, renderInfo)) : ""),
        ];
      }
    }
    class LitRenderer extends LitElementRenderer {
      constructor(tagName: string) {
        super(tagName);
        const element = this.element;
        const view = element as unknown as { render: () => unknown };
        const original = view.render.bind(element);
        view.render = () => hookRuntime.runElement(element, true, () => original());
      }
    }
    return {
      render: render as (value: unknown, info?: unknown) => Iterable<unknown>,
      renderers: [StreamRenderer, LitRenderer],
    };
  })());
}

function contextFor(view: UiView, server: boolean, schedule: () => void): ViewRenderContext {
  return {
    server,
    schedule,
    routerHost: { router: serverRouter(view), cells: createCells() },
    hosts: new Map(),
  };
}

function extractHead(html: string): UiDocument {
  const tags: string[] = [];
  const body = html.replace(headTag, (tag) => {
    tags.push(tag);
    return "";
  });
  return { head: tags.join(""), body };
}

function nothing(): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.close();
    },
  });
}

async function collect(view: UiView, signal: AbortSignal): Promise<string> {
  if (signal.aborted) {
    throw signal.reason ?? new Error("Aborted");
  }
  const runtime = await loadSsr();
  const context = contextFor(view, true, () => {});
  const template = viewTemplate.build(view, context);
  let html = "";
  for await (const chunk of runtime.render(template, {
    elementRenderers: runtime.renderers,
  }) as unknown as AsyncIterable<unknown>) {
    if (signal.aborted) {
      throw signal.reason ?? new Error("Aborted");
    }
    html += chunk;
  }
  return html;
}

async function renderDocument(view: UiView, signal: AbortSignal): Promise<UiDocument> {
  return extractHead(await collect(view, signal));
}

async function streamDocument(
  view: UiView,
  template: UiStreamTemplate,
  signal: AbortSignal,
): Promise<UiStream> {
  if (signal.aborted) {
    return { body: nothing(), error: signal.reason ?? new Error("Aborted") };
  }
  const runtime = await loadSsr();
  let iterator: Iterator<string | Promise<unknown>>;
  const shellParts: string[] = [];
  let pending: Promise<unknown> | undefined;
  try {
    const context = contextFor(view, true, () => {});
    const root = viewTemplate.build(view, context);
    iterator = runtime
      .render(root, { elementRenderers: runtime.renderers, deferHydration: true })
      [Symbol.iterator]() as Iterator<string | Promise<unknown>>;
    for (;;) {
      const next = iterator.next();
      if (next.done) {
        break;
      }
      if (typeof next.value === "string") {
        shellParts.push(next.value);
      } else if (next.value && typeof (next.value as Promise<unknown>).then === "function") {
        pending = next.value as Promise<unknown>;
        break;
      }
    }
  } catch (error) {
    return { body: nothing(), error };
  }
  const extracted = extractHead(shellParts.join(""));
  const prefix = template.before + extracted.head + template.between + extracted.body;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(prefix));
      let closed = false;
      let aborted = false;
      let abortResolve: (() => void) | undefined;
      const abortPromise = new Promise<"aborted">((resolve) => {
        abortResolve = () => resolve("aborted");
      });
      const finish = () => {
        if (closed) {
          return;
        }
        closed = true;
        signal.removeEventListener("abort", onAbort);
        controller.enqueue(encoder.encode(template.after));
        controller.close();
      };
      const onAbort = () => {
        aborted = true;
        abortResolve?.();
        finish();
      };
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
      const pump = async () => {
        let wait = pending;
        try {
          for (;;) {
            if (aborted || closed) {
              return;
            }
            if (wait !== undefined) {
              const raced = await Promise.race([
                wait.then(
                  () => "resolved" as const,
                  () => "resolved" as const,
                ),
                abortPromise,
              ]);
              if (raced === "aborted" || aborted) {
                finish();
                return;
              }
              wait = undefined;
            }
            const next = iterator.next();
            if (next.done) {
              finish();
              return;
            }
            if (typeof next.value === "string") {
              controller.enqueue(encoder.encode(next.value));
            } else if (next.value && typeof (next.value as Promise<unknown>).then === "function") {
              wait = next.value as Promise<unknown>;
            }
          }
        } catch (error) {
          signal.removeEventListener("abort", onAbort);
          if (!closed) {
            closed = true;
            controller.error(error);
          }
        }
      };
      void pump();
    },
  });
  return { body: stream };
}

/** The Lit runtime as a UI platform: `@lit-labs/ssr` renders templates and LitElement classes. */
export function litUiPlatform(options: LitUiPlatformOptions = {}): UiPlatformContract {
  let callHandler: Promise<NonNullable<UiPlatformContract["call"]>> | undefined;
  return {
    render: renderDocument,
    ...(options.streaming ? { stream: streamDocument } : {}),
    call: async (hash, request, environment) => {
      callHandler ??= import("./lit-actions.js").then(({ litActions }) =>
        litActions({ ...serverFunctionRegistry.all(), ...options.serverFunctions }),
      );
      const call = await callHandler;
      return call(hash, request, environment);
    },
  };
}
