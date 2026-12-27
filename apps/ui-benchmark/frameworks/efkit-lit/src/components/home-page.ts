import type { PageProps } from "@efkit/ui-platform-lit";
import { html } from "lit";

export function HomePage({ data }: PageProps<number>) {
  return html`
    <article class="page home-page">
      <h1>Home</h1>
      <p class="visitors">Visitors: ${data}</p>
      <a class="users-link" href="/users">Users</a>
    </article>
  `;
}
