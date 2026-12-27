import type { LayoutProps } from "@efkit/ui-platform-lit";
import { LitElement, html } from "lit";

export class UsersLayout extends LitElement {
  static properties = { data: {}, parents: {}, children: {}, slots: {} };
  declare data: LayoutProps["data"];
  declare parents: LayoutProps["parents"];
  declare children: LayoutProps["children"];
  declare slots: LayoutProps["slots"];

  render() {
    return html`
      <section class="users-layout" data-section=${String(this.data)}>
        <h2>${String(this.data)}</h2>
        ${this.children}
      </section>
    `;
  }
}

customElements.define("efkit-users-layout", UsersLayout);
