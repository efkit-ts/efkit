import type { ErrorPageProps } from "@efkit/ui-platform-lit";
import { html } from "lit";

export function NotFoundPage({ status }: ErrorPageProps) {
  return html`
    <article class="page error-page">
      <h1 class="error-status">Error ${status}</h1>
      <p class="error-message">Not Found</p>
    </article>
  `;
}

export function ServerErrorPage({ status }: ErrorPageProps) {
  return html`
    <article class="page error-page">
      <h1 class="error-status">Error ${status}</h1>
      <p class="error-message">Server Error</p>
    </article>
  `;
}

export function ErrorTrigger() {
  return html`<p>never rendered</p>`;
}
