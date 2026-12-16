import type { UiComponent, Environment, UiView } from "@efkit/ui-platform";
import { createClientEnvironment, mountedRoute } from "@efkit/ui-platform-ripple/client";
import { Layer } from "effect";
import { mount } from "ripple";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { PageA, PageB, Section, Shell } from "../fixtures/navigation.tsrx";
import { resources } from "../fixtures/resources";

/** Lets Ripple flush its effects. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

const targets: HTMLElement[] = [];
const unmounts: (() => void)[] = [];

function target(): HTMLElement {
  const element = document.createElement("div");
  document.body.append(element);
  targets.push(element);
  return element;
}

let environment: Environment;

beforeAll(async () => {
  environment = await createClientEnvironment(Layer.empty);
});

afterEach(() => {
  for (const unmount of unmounts.splice(0)) {
    unmount();
  }
  for (const element of targets.splice(0)) {
    element.remove();
  }
  document.head.innerHTML = "";
  resources.acquired = 0;
  resources.released = 0;
});

function view(page: UiComponent, layouts: readonly UiComponent[] = [Shell]): UiView {
  return {
    layouts: layouts.map((component) => ({
      component,
      environment,
      props: { data: "shell", parents: [], params: {}, children: undefined, slots: {} },
    })),
    page: {
      component: page,
      environment,
      props: {
        params: {},
        data: undefined,
        parents: layouts.map(() => "shell"),
        context: { url: "/", query: {} },
        slots: {},
      },
    },
  };
}

describe("a client route", () => {
  it("keeps the layouts a navigation shares mounted, with their state, and swaps the page", async () => {
    const route = mountedRoute(view(PageA));
    unmounts.push(mount(route.root(), { target: target() }));
    await settle();
    const shell = document.querySelector(".shell");
    const count = document.querySelector<HTMLButtonElement>(".count")!;
    count.click();
    count.click();
    await settle();
    expect(count.textContent).toBe("2");
    expect(resources.acquired).toBe(1);

    route.set(view(PageB));
    await settle();
    expect(document.querySelector(".shell")).toBe(shell);
    expect(document.querySelector(".count")).toBe(count);
    expect(count.textContent).toBe("2");
    expect(document.querySelector(".page-a")).toBeNull();
    expect(document.querySelector(".page-b")?.textContent).toBe("b");
    // Leaving the page aborted its query, which released what it had acquired.
    expect(resources.released).toBe(1);

    count.click();
    await settle();
    expect(count.textContent).toBe("3");
  });

  it("mounts a deeper layout inside the shared one, and removes it when a view goes without it", async () => {
    const route = mountedRoute(view(PageB));
    unmounts.push(mount(route.root(), { target: target() }));
    await settle();
    const shell = document.querySelector(".shell");

    route.set(view(PageB, [Shell, Section]));
    await settle();
    expect(document.querySelector(".shell")).toBe(shell);
    expect(shell?.querySelector(":scope > .section > .page-b")).not.toBeNull();

    route.set(view(PageA));
    await settle();
    expect(document.querySelector(".shell")).toBe(shell);
    expect(document.querySelector(".section")).toBeNull();
    expect(document.querySelector(".page-a")).not.toBeNull();
    expect(resources.acquired).toBe(1);
  });
});
