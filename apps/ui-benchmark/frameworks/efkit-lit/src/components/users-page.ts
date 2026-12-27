import type { PageProps } from "@efkit/ui-platform-lit";
import { LitElement, html } from "lit";
import type { BenchmarkUser } from "../../../shared/data.js";

export class UsersPage extends LitElement {
  static properties = { data: {}, context: {}, params: {}, parents: {}, slots: {} };
  declare data: PageProps<readonly BenchmarkUser[]>["data"];
  declare context: PageProps["context"];

  render() {
    const filter = this.context.query.filter ?? "";
    return html`
      <article class="page users-page">
        <h1>Users</h1>
        <form class="filter-form" method="get" action="/users">
          <input class="filter-input" name="filter" />
          <button class="filter-button" type="submit">Filter</button>
        </form>
        <p class="filter-value">${filter}</p>
        <ul class="users-list">
          ${this.data.map(
            (user) =>
              html`<li><a class="user-link" href=${`/users/${user.id}`}>${user.name}</a></li>`,
          )}
        </ul>
      </article>
    `;
  }
}

customElements.define("efkit-users-page", UsersPage);
