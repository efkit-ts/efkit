import type {
  ServerFunctions,
  UiDocument,
  UiPlatformContract,
  UiStream,
  UiStreamTemplate,
  UiView,
} from "@efkit/ui-platform";
import { rootId, serverFunctionRegistry } from "@efkit/ui-platform";
import { serverRouter } from "@efkit/ui-platform/router";
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import type { Cells } from "./cells.js";
import { withHeadScript } from "../lib/head-script.js";
import { Document } from "./document.js";
import { reactActions } from "./react-actions.js";
import { RouterContext } from "./router-context.js";
import { ServerViewRoot } from "./server-view.js";

/** What the React platform takes, beside the server functions the build registered. */
export interface ReactUiPlatformOptions {
  /**
   * Stream each page: the shell goes out as soon as it is built, and a Suspense boundary still
   * waiting follows when it settles. Without it a page is sent once everything has settled.
   */
  readonly streaming?: boolean;
  /** More server functions, by root-relative path: the `__efkitInline` exports of compiled component modules. */
  readonly serverFunctions?: ServerFunctions;
  /** The document's language, written as `<html lang>` and kept by the browser when it hydrates. */
  readonly lang?: string;
}

const serverCells: Cells = {
  cell: () => {
    throw new Error("A page rendered on the server has no reactive cells");
  },
  subscribe: () => () => {},
  revision: () => 0,
};

/** Renders the view as the document, with the router a page reads while the server renders it. */
function renderView(
  view: UiView,
  signal: AbortSignal,
  lang: string | undefined,
  onError?: (error: unknown) => void,
) {
  return renderToReadableStream(
    createElement(
      RouterContext,
      { value: { router: serverRouter(view), cells: serverCells } },
      createElement(Document, { lang }, createElement(ServerViewRoot, { view })),
    ),
    { signal, ...(onError ? { onError } : {}) },
  );
}

/** Splits the document React wrote into what goes inside the head and inside the root element. */
function split(html: string): UiDocument {
  const open = `<div id="${rootId}">`;
  const head = html.indexOf("<head>");
  const headEnd = html.indexOf("</head>");
  const start = html.indexOf(open);
  const end = html.lastIndexOf("</body>");
  const inner = html.slice(start + open.length, end);
  if (head === -1 || headEnd === -1 || start === -1 || end === -1 || !inner.endsWith("</div>")) {
    throw new Error("React rendered no document around the page");
  }
  return {
    head: html.slice(head + "<head>".length, headEnd),
    body: inner.slice(0, -"</div>".length),
  };
}

/** The page rendered whole: nothing is written before everything settled. */
async function render(view: UiView, signal: AbortSignal, lang?: string): Promise<UiDocument> {
  const failures: unknown[] = [];
  const rendered = await renderView(view, signal, lang, (error) => {
    failures.push(error);
  });
  await rendered.allReady;
  // A component that failed inside a Suspense boundary is the page's failure as much as one in
  // the shell: nothing was sent, so the error page still answers.
  if (failures.length > 0) {
    throw failures[0];
  }
  const document = split(await new Response(rendered).text());
  return lang ? { ...document, lang } : document;
}

/** A stream that is over before it began: what a failed shell leaves to write. */
const nothing = () =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      controller.close();
    },
  });

/** The page as a stream: the shell first, each Suspense boundary as it settles, the document closed last. */
async function stream(
  view: UiView,
  template: UiStreamTemplate,
  signal: AbortSignal,
  lang?: string,
): Promise<UiStream> {
  try {
    const rendered = await renderView(view, signal, lang);
    // The document's head carries the browser's files, then the payload, before React closes the head.
    return { body: withHeadScript(rendered, template.assets + template.payloadScript) };
  } catch (error) {
    // The shell failed before a byte was written: the platform still answers with its error page.
    return { body: nothing(), error };
  }
}

/**
 * The React runtime as a UI platform: `react-dom/server` renders each page as the document, whole
 * or streamed, and `react-actions` runs the server functions the build compiled out of components.
 */
export function reactUiPlatform(options: ReactUiPlatformOptions = {}): UiPlatformContract {
  const { lang } = options;
  return {
    render: (view, signal) => render(view, signal, lang),
    ...(options.streaming
      ? { stream: (view, template, signal) => stream(view, template, signal, lang) }
      : {}),
    call: reactActions({ ...serverFunctionRegistry.all(), ...options.serverFunctions }),
  };
}
