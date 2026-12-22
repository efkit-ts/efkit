import { Module } from "@efkit/core";
import { Layout, Page, UseUi, payloadPath } from "@efkit/ui-platform";
import { Layer } from "effect";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountUi } from "../../src/client/mount-ui.js";
import { PageA, PageB, PageC, Section, Shell, renders } from "../fixtures/navigation.tsx";
import {
  click,
  fullLoads,
  open,
  page,
  pageDocument,
  payloadOf,
  settle,
  text,
  write,
} from "./support";

@Layout(Shell, { path: "/" })
class ShellLayout {}

@Layout(Section, { path: "/section" })
class SectionLayout {}

@Page(PageA, "/a")
class PageARoute {}

@Page(PageB, "/b")
class PageBRoute {}

@Page(PageC, "/section/c")
class PageCRoute {}

@Module()
@UseUi("/", { routes: [ShellLayout, SectionLayout, PageARoute, PageBRoute, PageCRoute] })
class AppModule {}

const fetcher = (async (input: RequestInfo | URL) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const path = url.pathname.slice(payloadPath.length);
  return new Response(JSON.stringify(payloadOf(`/${path}`, path.startsWith("section") ? 2 : 1)), {
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

let unmount: (() => void) | undefined;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  for (const key of Object.keys(renders) as (keyof typeof renders)[]) {
    renders[key] = 0;
  }
});

afterEach(async () => {
  await act(async () => {
    unmount?.();
  });
  unmount = undefined;
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
  document.head.innerHTML = "";
});

describe("the view tree", () => {
  it("adopts the server's markup, and takes over its events", async () => {
    history.replaceState(null, "", "/a");
    write(await pageDocument(AppModule, payloadOf("/a")));
    const shell = document.querySelector(".shell");
    const count = document.querySelector<HTMLButtonElement>(".count")!;
    unmount = await mountUi(AppModule, { target: page(), layer: Layer.empty, fetch: fetcher });
    await settle();
    expect(document.querySelector(".shell")).toBe(shell);
    expect(document.querySelector(".count")).toBe(count);
    expect(text(".page-a")).toContain("a");
    click(".count");
    await settle();
    expect(count.textContent).toBe("1");
  });

  it("keeps the layouts a navigation shares mounted, with their state, and renders only the page that moved", async () => {
    unmount = await open(AppModule, { payload: payloadOf("/a"), fetch: fetcher });
    await settle();
    const shell = document.querySelector(".shell");
    const count = document.querySelector<HTMLButtonElement>(".count")!;
    click(".count");
    click(".count");
    await settle();
    expect(count.textContent).toBe("2");
    const before = { ...renders };
    click(".to-b");
    await settle();
    expect(document.querySelector(".shell")).toBe(shell);
    expect(document.querySelector(".count")).toBe(count);
    expect(count.textContent).toBe("2");
    expect(document.querySelector(".page-a")).toBeNull();
    expect(text(".page-b")).toContain("b");
    expect(renders.shell).toBe(before.shell);
    expect(renders.pageA).toBe(before.pageA);
    expect(renders.pageB).toBe(before.pageB + 1);
    expect(fullLoads()).toEqual([]);
  });

  it("mounts a deeper layout inside the shared one, and removes it when a view goes without it", async () => {
    unmount = await open(AppModule, { payload: payloadOf("/b"), fetch: fetcher });
    await settle();
    const shell = document.querySelector(".shell");
    click(".to-a");
    await settle();
    click(".to-c");
    await settle();
    expect(document.querySelector(".shell")).toBe(shell);
    expect(document.querySelector(".shell > .section > .page-c")).not.toBeNull();
    click(".to-a");
    await settle();
    expect(document.querySelector(".shell")).toBe(shell);
    expect(document.querySelector(".section")).toBeNull();
    expect(document.querySelector(".page-a")).not.toBeNull();
  });

  it("follows a layout's own new data in place, keeping its state", async () => {
    unmount = await open(AppModule, { payload: payloadOf("/a"), fetch: fetcher });
    await settle();
    const count = document.querySelector<HTMLButtonElement>(".count")!;
    click(".count");
    await settle();
    const shell = document.querySelector(".shell");
    // Every payload here gives the layout the same data: the navigation renders the page alone.
    click(".to-b");
    await settle();
    expect(document.querySelector(".shell")).toBe(shell);
    expect(document.querySelector(".count")).toBe(count);
    expect(count.textContent).toBe("1");
  });
});
