import type { PageProps } from "@efkit/ui-platform-lit";
import { html } from "lit";
import type { BenchmarkUser } from "../../../shared/data.js";

export function UserDetailPage({ data }: PageProps<BenchmarkUser | null>) {
  return html`
    <article class="page user-page">
      <h1 class="user-name">${data ? data.name : "Unknown user"}</h1>
      <p class="user-city">${data ? data.city : "Unknown city"}</p>
      <a class="back-link" href="/users">Back</a>
    </article>
  `;
}
