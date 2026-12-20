import { mount } from "ripple";
import { afterEach, describe, expect, it } from "vitest";
import { AtomCounter, atoms, count, registry } from "./fixtures/atom.tsrx";

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

/** How many listeners the registry holds for an atom, over every component that reads it. */
const listeners = (atom: unknown) => registry.getNodes().get(atom as never)?.listeners.size ?? 0;

let unmount: (() => void) | undefined;
afterEach(() => {
  unmount?.();
  unmount = undefined;
  document.body.innerHTML = "";
  registry.set(count, 0);
});

// An Effect Atom in a Ripple component, through `useAtom`.
describe("an Effect Atom in a Ripple component", () => {
  it("re-renders on a write from the component, and derived atoms follow", async () => {
    const target = document.body.appendChild(document.createElement("div"));
    unmount = mount(AtomCounter, { target });
    await settle();
    expect(target.querySelector(".atom")?.textContent).toBe("0/0");
    target.querySelector<HTMLButtonElement>(".atom-inc")!.click();
    await settle();
    expect(target.querySelector(".atom")?.textContent).toBe("1/2");
  });

  it("re-renders on a write from outside any component, such as a service", async () => {
    const target = document.body.appendChild(document.createElement("div"));
    unmount = mount(AtomCounter, { target });
    await settle();
    registry.set(count, 5);
    await settle();
    expect(target.querySelector(".atom")?.textContent).toBe("5/10");
  });

  it("stops listening when the component unmounts", async () => {
    const target = document.body.appendChild(document.createElement("div"));
    unmount = mount(AtomCounter, { target });
    await settle();
    expect(listeners(count)).toBe(1);

    unmount();
    unmount = undefined;
    await settle();
    for (const atom of atoms) {
      expect(listeners(atom)).toBe(0);
    }
    // A write after unmount reaches nobody and throws nothing.
    expect(() => registry.set(count, 9)).not.toThrow();
    expect(target.querySelector(".atom")).toBeNull();
  });
});
