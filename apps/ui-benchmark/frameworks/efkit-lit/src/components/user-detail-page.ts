import type { PageProps } from "@efkit/ui-platform-lit";
import { LitElement, html } from "lit";
import type { BenchmarkUser } from "../../../shared/data.js";

export class UserDetailPage extends LitElement {
  static properties = { data: {}, params: {}, parents: {}, context: {}, slots: {} };
  declare data: PageProps<BenchmarkUser | null>["data"];

  render() {
    return html`
      <article class="page user-page">
        <h1 class="user-name">${this.data ? this.data.name : "Unknown user"}</h1>
        <p class="user-city">${this.data ? this.data.city : "Unknown city"}</p>
        <a class="back-link" href="/users">Back</a>
      </article>
    `;
  }
}

customElements.define("efkit-user-detail-page", UserDetailPage);
