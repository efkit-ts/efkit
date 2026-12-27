import type { PageProps } from "@efkit/ui-platform-lit";
import { useDispatcher } from "@efkit/ui-platform-lit";
import { LitElement, html } from "lit";
import { Increment } from "../actions.js";

export class ActionPage extends LitElement {
  static properties = { data: {}, count: { state: true }, synced: { state: true } };
  declare data: PageProps<number>["data"];
  declare count: number;
  declare synced: boolean;

  @useDispatcher(Increment)
  private increment!: (action: Increment) => Promise<number>;

  constructor() {
    super();
    this.count = 0;
    this.synced = false;
  }

  willUpdate(changed: Map<PropertyKey, unknown>) {
    if (changed.has("data") && !this.synced) {
      this.count = this.data;
      this.synced = true;
    }
  }

  render() {
    return html`
      <article class="page action-page">
        <h1>Action</h1>
        <p class="count" data-count=${this.count}>${this.count}</p>
        <button
          class="increment"
          @click=${async () => {
            this.count = await this.increment(new Increment({}));
          }}
        >
          Increment
        </button>
      </article>
    `;
  }
}

customElements.define("efkit-action-page", ActionPage);
