import { mount } from "ripple";
import { afterEach, describe, expect, it } from "vitest";
import { AtomCounter, count, open, registry } from "../fixtures/atom.tsrx";

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

let unmount: (() => void) | undefined;
afterEach(() => {
  unmount?.();
  unmount = undefined;
  document.body.innerHTML = "";
  registry.set(count, 0);
});

// Effect's Atom, wired to Ripple by the application: Efkit ships no bridge, and none is needed.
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
    expect(open.count).toBe(2);
    unmount();
    unmount = undefined;
    await settle();
    expect(open.count).toBe(0);
    // A write after unmount reaches nobody and throws nothing.
    expect(() => registry.set(count, 9)).not.toThrow();
    expect(target.querySelector(".atom")).toBeNull();
  });
});
