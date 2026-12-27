import type { DialogProps } from "@efkit/ui/dialog";
import { LitElement, html } from "lit";

const css = `
.efkit-dialog-backdrop {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: grid;
  place-items: center;
  background: rgb(27 31 36 / 0.45);
}
.efkit-dialog {
  min-width: 18rem;
  max-width: 24rem;
  padding: 1.25rem;
  border-radius: 0.5rem;
  background: #fff;
  color: #1b1f24;
  font-family: system-ui, sans-serif;
  box-shadow: 0 0.5rem 1.5rem rgb(27 31 36 / 0.25);
}
.efkit-dialog h2 {
  margin: 0 0 0.5rem;
  font-size: 1.1rem;
  text-transform: capitalize;
}
.efkit-dialog p {
  margin: 0;
}
.efkit-dialog-input {
  box-sizing: border-box;
  width: 100%;
  margin-top: 0.75rem;
  padding: 0.4rem 0.6rem;
  border: 1px solid #d8dce2;
  border-radius: 0.25rem;
  font: inherit;
}
.efkit-dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  margin-top: 1rem;
}
.efkit-dialog button {
  padding: 0.4rem 0.9rem;
  border: 1px solid #d8dce2;
  border-radius: 0.25rem;
  background: #fff;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.efkit-dialog .efkit-dialog-submit {
  border-color: #3558c4;
  background: #3558c4;
  color: #fff;
}
`;

/** The package's dialog, over the page and styled by itself. */
export class DialogView extends LitElement {
  static properties = {
    kind: {},
    message: {},
    title: {},
    defaultText: {},
    submitLabel: {},
    cancelLabel: {},
    onSubmit: {},
    onCancel: {},
    text: { state: true },
  };
  declare kind: DialogProps["kind"];
  declare message: DialogProps["message"];
  declare title: string;
  declare defaultText: DialogProps["defaultText"];
  declare submitLabel: DialogProps["submitLabel"];
  declare cancelLabel: DialogProps["cancelLabel"];
  declare onSubmit: DialogProps["onSubmit"];
  declare onCancel: DialogProps["onCancel"];
  declare text: string;

  constructor() {
    super();
    this.text = "";
  }

  willUpdate(changed: Map<PropertyKey, unknown>): void {
    if (changed.has("defaultText") && !this.hasUpdated) {
      this.text = this.defaultText ?? "";
    }
  }

  render() {
    const submit = () => this.onSubmit(this.kind === "prompt" ? this.text : undefined);
    return html`
      <style>
        ${css}
      </style>
      <div class="efkit-dialog-backdrop">
        <div
          class="efkit-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="efkit-dialog-title"
          @keydown=${(event: KeyboardEvent) => {
            if (event.key === "Escape") {
              this.onCancel();
            }
          }}
        >
          <h2 id="efkit-dialog-title">${this.title || this.kind}</h2>
          <p>${this.message}</p>
          ${
            this.kind === "prompt"
              ? html`<input
                  class="efkit-dialog-input"
                  aria-label=${this.message}
                  autofocus
                  .value=${this.text}
                  @input=${(event: Event) => {
                    this.text = (event.currentTarget as HTMLInputElement).value;
                  }}
                  @focus=${(event: Event) => (event.currentTarget as HTMLInputElement).select()}
                  @keydown=${(event: KeyboardEvent) => {
                    if (event.key === "Enter") {
                      submit();
                    }
                  }}
                />`
              : null
          }
          <div class="efkit-dialog-actions">
            <button
              class="efkit-dialog-submit"
              autofocus=${this.kind !== "prompt"}
              @click=${submit}
            >
              ${this.submitLabel}
            </button>
            ${
              this.kind !== "alert"
                ? html`<button class="efkit-dialog-cancel" @click=${this.onCancel}>
                    ${this.cancelLabel}
                  </button>`
                : null
            }
          </div>
        </div>
      </div>
    `;
  }
}
