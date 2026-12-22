import type { Children, Component } from "@kitajs/html";
import { renderJsx } from "../../lib/render-jsx.js";
import { JsxRenderer } from "../../services/jsx-renderer.js";
import { compileCss } from "../lib/compile-css.js";
import { inlineCss } from "../lib/inline-css.js";

type Build = (candidates: readonly string[]) => string;

export class EmailRenderer extends JsxRenderer {
  readonly #css: string | undefined;
  #build: Promise<Build> | undefined;

  /** `css` is the stylesheet appended to the email sheet. */
  constructor(css?: string) {
    super();
    this.#css = css;
  }

  render(children: Children): Promise<string>;
  render<P extends object>(component: Component<P>, props: P): Promise<string>;
  async render(input: Children | Component<object>, props?: object): Promise<string> {
    const rendered = await renderJsx(input, props);
    const html = /^<html[\s>]/i.test(rendered.trimStart())
      ? `<!doctype html>${rendered}`
      : rendered;
    this.#build ??= compileCss(this.#css);
    return inlineCss(html, await this.#build);
  }
}
