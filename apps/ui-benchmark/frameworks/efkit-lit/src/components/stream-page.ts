import type { PageProps } from "@efkit/ui-platform-lit";
import { stream, useDispatcher } from "@efkit/ui-platform-lit";
import { LitElement, html } from "lit";
import { Late } from "../actions.js";

export class StreamPage extends LitElement {
  static properties = { data: {}, params: {}, parents: {}, context: {}, slots: {} };
  declare data: PageProps["data"];
  #answer: Promise<string> | undefined;

  render() {
    const late = useDispatcher(Late);
    this.#answer ??= late(new Late({}));
    return html`
      <article class="page stream-page">
        <h1>Stream</h1>
        <p class="shell">shell</p>
        ${stream(this.#answer, html`<p class="pending">pending</p>`)}
      </article>
    `;
  }
}

customElements.define("efkit-stream-page", StreamPage);
