import type { ComponentType, ReactElement } from "react";
import { render as renderEmail } from "@react-email/render";
import createDOMPurify from "dompurify";
import { createElement, isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactRendererOptions } from "../types/react-renderer.js";

export class ReactRenderer {
  readonly #options: ReactRendererOptions;
  readonly #sanitize: ((html: string, wholeDocument: boolean) => string) | undefined;

  constructor(options: ReactRendererOptions = {}) {
    this.#options = options;
    if (options.sanitize) {
      const purify = createDOMPurify(options.sanitize.window);
      if (!purify.isSupported) {
        throw new TypeError("ReactRenderer requires a DOMPurify-supported window");
      }
      const policy = options.sanitize.policy;
      this.#sanitize = (html, wholeDocument) =>
        purify.sanitize(html, {
          WHOLE_DOCUMENT: wholeDocument,
          ...policy,
          RETURN_DOM: false,
          RETURN_DOM_FRAGMENT: false,
          RETURN_TRUSTED_TYPE: false,
        });
    }
  }

  render(input: ReactElement): Promise<string>;
  render<P extends object>(input: ComponentType<P>, props: P): Promise<string>;
  async render<P extends object>(
    input: ReactElement | ComponentType<P>,
    props?: P,
  ): Promise<string> {
    const element = isValidElement(input) ? input : createElement(input as ComponentType<P>, props);
    const html = renderToStaticMarkup(element, this.#options.render);
    return this.#sanitize ? this.#sanitize(html, false) : html;
  }

  renderEmail(input: ReactElement): Promise<string>;
  renderEmail<P extends object>(input: ComponentType<P>, props: P): Promise<string>;
  async renderEmail<P extends object>(
    input: ReactElement | ComponentType<P>,
    props?: P,
  ): Promise<string> {
    const element = isValidElement(input) ? input : createElement(input as ComponentType<P>, props);
    const html = await renderEmail(element);
    return this.#sanitize ? this.#sanitize(html, true) : html;
  }
}
