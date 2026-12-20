import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { StoreCounter, count, listenersOfCount } from "./fixtures/use-store.tsx";

/** Lets React flush its renders and effects. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

let root: Root | undefined;
afterEach(() => {
  root?.unmount();
  root = undefined;
  document.body.innerHTML = "";
  count.set(0);
});

/** Renders the counter into an element of the page; returns the element. */
function render(): HTMLElement {
  const target = document.body.appendChild(document.createElement("div"));
  (root = createRoot(target)).render(createElement(StoreCounter));
  return target;
}

describe("useStore", () => {
  it("gives a component the store's value, and renders it again when the store changes", async () => {
    const target = render();
    await settle();
    expect(target.textContent).toBe("0/0");

    target.querySelector<HTMLButtonElement>(".use-store")!.click();
    await settle();
    expect(target.textContent).toBe("1/2");

    count.set(5);
    await settle();
    expect(target.textContent).toBe("5/10");
  });

  it("subscribes for as long as the component is mounted", async () => {
    render();
    await settle();
    expect(listenersOfCount()).toBeGreaterThan(0);

    root!.unmount();
    root = undefined;
    await settle();
    expect(listenersOfCount()).toBe(0);
  });
});
