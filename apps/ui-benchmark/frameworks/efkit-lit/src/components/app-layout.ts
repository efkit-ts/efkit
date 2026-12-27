import type { LayoutProps } from "@efkit/ui-platform-lit";
import { LitElement, html } from "lit";
import "./layout-counter.js";

export class AppLayout extends LitElement {
  static properties = { data: {}, parents: {}, children: {}, slots: {} };
  declare data: LayoutProps["data"];
  declare parents: LayoutProps["parents"];
  declare children: LayoutProps["children"];
  declare slots: LayoutProps["slots"];

  render() {
    return html`
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Efkit UI Benchmark</title>
      <div class="app-shell" data-framework="efkit-lit">
        <header class="site-header">
          <a class="home-link" href="/">${String(this.data)}</a>
          <nav class="site-nav">
            <a class="nav-users" href="/users">Users</a>
            <a class="nav-stream" href="/stream">Stream</a>
            <a class="nav-action" href="/action">Action</a>
          </nav>
          <efkit-layout-counter></efkit-layout-counter>
        </header>
        <main class="site-main">${this.children}</main>
        <footer class="site-footer">${String(this.data)}</footer>
      </div>
    `;
  }
}

customElements.define("efkit-app-layout", AppLayout);
