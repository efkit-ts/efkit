import { useState } from "@efkit/ui-lit";
import { html } from "lit";

export function LayoutCounter() {
  const [count, setCount] = useState(0);
  return html`<button class="layout-count" @click=${() => setCount((n) => n + 1)}>
    Layout: ${count}
  </button>`;
}
