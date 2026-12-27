import type { PageProps } from "@efkit/ui-platform-lit";
import { useState } from "@efkit/ui-lit";
import { stream, useDispatcher } from "@efkit/ui-platform-lit";
import { html } from "lit";
import { Late } from "../actions.js";

export function StreamPage(_props: PageProps) {
  const late = useDispatcher(Late);
  const [result] = useState(() => late(new Late({})));
  return html`
    <article class="page stream-page">
      <h1>Stream</h1>
      <p class="shell">shell</p>
      ${stream(result, html`<p class="pending">pending</p>`)}
    </article>
  `;
}
