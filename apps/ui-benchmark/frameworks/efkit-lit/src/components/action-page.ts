import type { PageProps } from "@efkit/ui-platform-lit";
import { useState } from "@efkit/ui-lit";
import { useDispatcher } from "@efkit/ui-platform-lit";
import { html } from "lit";
import { Increment } from "../actions.js";

export function ActionPage({ data }: PageProps<number>) {
  const [count, setCount] = useState(data);
  const increment = useDispatcher(Increment);
  return html`
    <article class="page action-page">
      <h1>Action</h1>
      <p class="count" data-count=${count}>${count}</p>
      <button
        class="increment"
        @click=${async () => {
          setCount(await increment(new Increment({})));
        }}
      >
        Increment
      </button>
    </article>
  `;
}
