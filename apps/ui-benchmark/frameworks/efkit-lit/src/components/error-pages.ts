import type { ErrorPageProps } from "@efkit/ui-platform-lit";
import { LitElement, html } from "lit";

export class NotFoundPage extends LitElement {
  static properties = { status: {} };
  declare status: ErrorPageProps["status"];

  render() {
    return html`
      <article class="page error-page">
        <h1 class="error-status">Error ${this.status}</h1>
        <p class="error-message">Not Found</p>
      </article>
    `;
  }
}

export class ServerErrorPage extends LitElement {
  static properties = { status: {} };
  declare status: ErrorPageProps["status"];

  render() {
    return html`
      <article class="page error-page">
        <h1 class="error-status">Error ${this.status}</h1>
        <p class="error-message">Server Error</p>
      </article>
    `;
  }
}

export class ErrorTrigger extends LitElement {
  render() {
    return html`<p>never rendered</p>`;
  }
}

customElements.define("efkit-not-found-page", NotFoundPage);
customElements.define("efkit-server-error-page", ServerErrorPage);
customElements.define("efkit-error-trigger", ErrorTrigger);
