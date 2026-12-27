import type { LayoutProps } from "@efkit/ui-platform-lit";
import { html } from "lit";

export function UsersLayout({ data, children }: LayoutProps) {
  return html`
    <section class="users-layout" data-section=${String(data)}>
      <h2>${String(data)}</h2>
      ${children}
    </section>
  `;
}
