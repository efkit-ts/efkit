import type { PageProps } from "@efkit/ui-platform-lit";
import { LitElement, html } from "lit";

export class HomePage extends LitElement {
  static properties = { data: {} };
  declare data: PageProps<number>["data"];

  render() {
    return html`
      <article class="page home-page">
        <h1>Home</h1>
        <p class="visitors">Visitors: ${this.data}</p>
        <a class="users-link" href="/users">Users</a>
      </article>
    `;
  }
}

customElements.define("efkit-home-page", HomePage);
