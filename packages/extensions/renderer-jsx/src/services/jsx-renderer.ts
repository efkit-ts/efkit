import type { Children, Component } from "@kitajs/html";
import { renderJsx } from "../lib/render-jsx.js";

export class JsxRenderer {
  render(children: Children): Promise<string>;
  render<P extends object>(component: Component<P>, props: P): Promise<string>;
  render(input: Children | Component<object>, props?: object): Promise<string> {
    return renderJsx(input, props);
  }
}
