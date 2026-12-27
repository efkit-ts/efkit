import type { PageProps } from "@efkit/ui-platform-lit";
import { html } from "lit";
import type { BenchmarkUser } from "../../../shared/data.js";

export function UsersPage({ data, context }: PageProps<readonly BenchmarkUser[]>) {
  const filter = context.query.filter ?? "";
  return html`
    <article class="page users-page">
      <h1>Users</h1>
      <form class="filter-form" method="get" action="/users">
        <input class="filter-input" name="filter" />
        <button class="filter-button" type="submit">Filter</button>
      </form>
      <p class="filter-value">${filter}</p>
      <ul class="users-list">
        ${data.map(
          (user) =>
            html`<li><a class="user-link" href=${`/users/${user.id}`}>${user.name}</a></li>`,
        )}
      </ul>
    </article>
  `;
}
