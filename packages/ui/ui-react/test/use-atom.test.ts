import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { AtomCounter, count, doubled, registry } from "./fixtures/use-atom.tsx";

/** Lets React flush its renders and effects. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

/** How many listeners the registry holds for an atom. */
const listeners = (atom: unknown) => registry.getNodes().get(atom as never)?.listeners.size ?? 0;

let root: Root | undefined;
afterEach(() => {
  root?.unmount();
  root = undefined;
  document.body.innerHTML = "";
  registry.set(count, 0);
});

/** Renders the counter into an element of the page; returns the element. */
function render(): HTMLElement {
  const target = document.body.appendChild(document.createElement("div"));
  (root = createRoot(target)).render(createElement(AtomCounter));
  return target;
}

describe("useAtom", () => {
  it("gives a component the atom's value, and renders it again when the registry writes", async () => {
    const target = render();
    await settle();
    expect(target.textContent).toBe("0/0");

    target.querySelector<HTMLButtonElement>(".use-atom")!.click();
    await settle();
    expect(target.textContent).toBe("1/2");

    registry.set(count, 5);
    await settle();
    expect(target.textContent).toBe("5/10");
  });

  it("subscribes for as long as the component is mounted", async () => {
    render();
    await settle();
    expect(listeners(count)).toBeGreaterThan(0);

    root!.unmount();
    root = undefined;
    await settle();
    expect(listeners(count)).toBe(0);
    expect(listeners(doubled)).toBe(0);
  });
});
