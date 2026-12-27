import type { Environment } from "@efkit/ui-platform";
import type { ReactiveController } from "lit";
import { LitElement, html, render } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { installLitHooks } from "../../src/client/install-hooks.js";
import { useRouter } from "../../src/router/use-router.js";
import { createCells } from "../../src/services/cells.js";
import { hookRuntime } from "../../src/services/hook-runtime.js";
import { defineLevelElement } from "../../src/services/level-element.js";

installLitHooks();
defineLevelElement();

class CounterController implements ReactiveController {
  #host: LitElement;
  #value = 0;

  constructor(host: LitElement) {
    this.#host = host;
  }

  hostConnected(): void {}

  get value(): number {
    return this.#value;
  }

  increment(): void {
    this.#value += 1;
    this.#host.requestUpdate();
  }
}

function useCounter(): CounterController {
  return hookRuntime.controller((host) => new CounterController(host as LitElement));
}

class HookProbe extends LitElement {
  controller: CounterController | undefined;

  render() {
    const counter = (this.controller ??= useCounter());
    return html`<button @click=${() => counter.increment()}>${counter.value}</button>`;
  }
}
customElements.define("efkit-hook-probe", HookProbe);

class EnvironmentProbe extends LitElement {
  render() {
    const environment = hookRuntime.environment() as (Environment & { name?: string }) | undefined;
    return html`<span>${environment?.name ?? "missing"}</span>`;
  }
}
customElements.define("efkit-environment-probe", EnvironmentProbe);

const targets: HTMLElement[] = [];
afterEach(() => {
  for (const target of targets.splice(0)) {
    render(null, target);
    target.remove();
  }
});

it("attaches controllers from a LitElement render and re-renders natively", async () => {
  const target = document.body.appendChild(document.createElement("div"));
  targets.push(target);
  render(html`<efkit-hook-probe></efkit-hook-probe>`, target);
  const element = target.querySelector("efkit-hook-probe") as HookProbe;
  await element.updateComplete;
  const button = element.shadowRoot!.querySelector("button")!;
  expect(button.textContent).toBe("0");
  button.click();
  await element.updateComplete;
  expect(element.shadowRoot!.querySelector("button")!.textContent).toBe("1");
});

it("resolves the page environment through Lit context for descendant elements", async () => {
  const target = document.body.appendChild(document.createElement("div"));
  targets.push(target);
  const environment = {
    name: "product",
    run: (work: () => unknown) => Promise.resolve(work()),
    resolve: () => undefined,
  } as unknown as Environment;
  const level = {
    environment,
    routerHost: undefined,
    server: false,
  };
  render(
    html`<efkit-level .level=${level}
      ><efkit-environment-probe></efkit-environment-probe
    ></efkit-level>`,
    target,
  );
  const element = target.querySelector("efkit-environment-probe") as EnvironmentProbe;
  for (let index = 0; index < 4; index += 1) {
    await element.updateComplete;
    await Promise.resolve();
  }
  expect(element.shadowRoot!.querySelector("span")!.textContent).toBe("product");
});

it("subscribes a functional component to router cells through a controller", () => {
  const cells = createCells();
  const router = { name: "router" };
  const schedule = vi.fn();
  const host = hookRuntime.createHost("router", schedule, false);
  host.routerHost = { router: router as never, cells };
  expect(hookRuntime.run(host, () => useRouter())).toBe(router);
  hookRuntime.commit(host);
  const cell = cells.cell(0);
  cell.value = 1;
  expect(schedule).toHaveBeenCalledOnce();
  hookRuntime.cleanup(host);
  cell.value = 2;
  expect(schedule).toHaveBeenCalledOnce();
});
