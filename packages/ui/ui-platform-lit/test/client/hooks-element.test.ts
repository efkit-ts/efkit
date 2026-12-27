import { LitElement, html } from "lit";
import { expect, it } from "vitest";
import { installLitHooks } from "../../src/client/install-hooks.js";
import { hookRuntime, type ElementLevel } from "../../src/services/hook-runtime.js";

installLitHooks();

class HookProbe extends LitElement {
  setCount: ((next: number | ((previous: number) => number)) => void) | undefined;

  render() {
    const [count, setCount] = hookRuntime.useState(0);
    this.setCount = setCount;
    return html`<button @click=${() => setCount((value) => value + 1)}>${count}</button>`;
  }
}
customElements.define("efkit-hook-probe", HookProbe);

it("runs hooks inside a LitElement render and re-renders on state change", async () => {
  const element = document.createElement("efkit-hook-probe") as HookProbe & {
    __efkitLevel?: ElementLevel;
  };
  element.__efkitLevel = {
    environment: {
      run: (work: () => unknown) => Promise.resolve(work()),
      resolve: () => undefined,
    } as unknown as ElementLevel["environment"],
    routerHost: undefined,
    server: false,
  };
  document.body.append(element);
  try {
    await element.updateComplete;
    const button = element.shadowRoot!.querySelector("button")!;
    expect(button.textContent).toBe("0");
    button.click();
    await element.updateComplete;
    expect(element.shadowRoot!.querySelector("button")!.textContent).toBe("1");
  } finally {
    element.remove();
  }
});
