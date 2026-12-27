import { LitElement, html } from "lit";

export class LayoutCounter extends LitElement {
  static properties = { count: { state: true } };
  declare count: number;

  constructor() {
    super();
    this.count = 0;
  }

  render() {
    return html`<button class="layout-count" @click=${() => this.count++}>
      Layout: ${this.count}
    </button>`;
  }
}

customElements.define("efkit-layout-counter", LayoutCounter);
