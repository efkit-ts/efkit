import { render } from "lit";

function defineStreamElement(): void {
  if (typeof HTMLElement !== "function") {
    return;
  }
  const registry = globalThis.customElements;
  if (!registry || registry.get("efkit-stream") !== undefined) {
    return;
  }
  class EfkitStreamElement extends HTMLElement {
    static observedAttributes: string[] = [];
    promise: Promise<unknown> | undefined;
    fallback: unknown;

    connectedCallback(): void {
      const shadow = this.shadowRoot ?? this.attachShadow({ mode: "open" });
      const promise = this.promise;
      if (!promise) {
        if (this.fallback !== undefined) {
          shadow.innerHTML = "";
          render(this.fallback as never, shadow);
        }
        return;
      }
      void promise.then((value) => {
        if (!this.isConnected) {
          return;
        }
        shadow.innerHTML = "";
        render(value as never, shadow);
      });
    }
  }
  registry.define("efkit-stream", EfkitStreamElement);
}

export const streamElement = { define: defineStreamElement };
