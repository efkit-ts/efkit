import { mount } from "ripple";
import { afterEach, describe, expect, it } from "vitest";
import {
  FunctionStore,
  StoreCounter,
  callback,
  count,
  listenersOfCount,
} from "./fixtures/use-store.tsrx";

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

let unmount: (() => void) | undefined;
afterEach(() => {
  unmount?.();
  unmount = undefined;
  document.body.innerHTML = "";
  count.set(0);
  callback.set(() => 1);
});

describe("useStore", () => {
  it("gives a component the store's value, and renders it again when the store changes", async () => {
    const target = document.body.appendChild(document.createElement("div"));
    unmount = mount(StoreCounter, { target });
    await settle();
    expect(target.querySelector(".use-store")?.textContent).toBe("0/0");

    target.querySelector<HTMLButtonElement>(".use-store-inc")!.click();
    await settle();
    expect(target.querySelector(".use-store")?.textContent).toBe("1/2");

    count.set(5);
    await settle();
    expect(target.querySelector(".use-store")?.textContent).toBe("5/10");
  });

  it("follows a store whose value is a function", async () => {
    const target = document.body.appendChild(document.createElement("div"));
    unmount = mount(FunctionStore, { target });
    await settle();
    expect(target.querySelector(".use-store-fn")?.textContent).toBe("1");

    target.querySelector<HTMLButtonElement>(".use-store-fn")!.click();
    await settle();
    expect(target.querySelector(".use-store-fn")?.textContent).toBe("2");
  });

  it("subscribes for as long as the component is mounted", async () => {
    const target = document.body.appendChild(document.createElement("div"));
    unmount = mount(StoreCounter, { target });
    await settle();
    expect(listenersOfCount()).toBeGreaterThan(0);

    unmount();
    unmount = undefined;
    await settle();
    expect(listenersOfCount()).toBe(0);
    // A write after unmount reaches nobody and throws nothing.
    expect(() => count.set(9)).not.toThrow();
    expect(target.querySelector(".use-store")).toBeNull();
  });
});
