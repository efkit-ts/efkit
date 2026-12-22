import { Module } from "@efkit/core";
import { Layout, Page, UseUi, payloadId, payloadPath, rootId } from "@efkit/ui-platform";
import { Layer } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { mountUi } from "../../src/client/mount-ui.js";
import { DataShell, RouterOne, RouterTwo } from "../fixtures/hydration.tsrx";

@Layout(DataShell, "/")
class ShellLayout {}

@Page(RouterOne, "/one")
class OnePage {}

@Page(RouterTwo, "/two/:id")
class TwoPage {}

@Module()
@UseUi("/", { routes: [ShellLayout, OnePage, TwoPage] })
class AppModule {}

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

/** What each layout's handle() returns, by path: the server's answer to a request, as the test sets it. */
const layoutData: Record<string, string> = {};

const payload = (path: string, params: Record<string, string> = {}) => ({
  // The server sends the route as declared, not the address it matched.
  path: params.id ? "/two/:id" : path,
  params,
  data: undefined,
  parents: [layoutData[path] ?? "v1"],
  context: { url: `http://localhost${path}`, query: {} },
  slots: {},
});

/** The document the server writes for a page. */
const documentOf = (path: string, params?: Record<string, string>) =>
  `<!doctype html><title>${path}</title><script id="${payloadId}" type="application/json">${JSON.stringify(payload(path, params))}</script><div id="${rootId}"></div>`;

/** The payload the server answers now: built per request, so the data a test sets is the data sent. */
const pages: Record<string, () => object> = {
  "/one": () => payload("/one"),
  "/two/7": () => payload("/two/7", { id: "7" }),
  "/two/9": () => payload("/two/9", { id: "9" }),
  // A server of another shape: a deploy happened since this page was loaded.
  "/skewed": () => ({ ...payload("/one"), plan: "another-shape" }),
};
const requested: string[] = [];
const loads: string[] = [];
const fetcher = (async (input: RequestInfo | URL) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const address = `/${url.pathname.slice(payloadPath.length)}`;
  requested.push(address + url.search);
  if (address === "/cancel") {
    return new Response(null, { status: 204 });
  }
  const page = pages[address];
  return page
    ? new Response(JSON.stringify(page()), { headers: { "content-type": "application/json" } })
    : new Response("missing", { status: 404, headers: { "content-type": "text/plain" } });
}) as typeof fetch;

let unmount: (() => void) | undefined;

async function start(path: string) {
  history.replaceState(null, "", path);
  document.body.innerHTML = documentOf(path.split("?")[0]!).replace(/^.*<script/, "<script");
  unmount = await mountUi(AppModule, {
    target: document.getElementById(rootId)!,
    layer: Layer.empty,
    fetch: fetcher,
    fullLoad: (target) => void loads.push(target.pathname),
  });
  await settle();
}

afterEach(() => {
  unmount?.();
  unmount = undefined;
  document.body.innerHTML = "";
  requested.length = 0;
  loads.length = 0;
  localStorage.removeItem("return-to");
  for (const path of Object.keys(layoutData)) {
    delete layoutData[path];
  }
});

const where = () => document.querySelector(".where")?.textContent;
const click = (selector: string) =>
  document
    .querySelector(selector)!
    .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));

describe("the browser router", () => {
  it("reads where the server rendered the page", async () => {
    await start("/one?tab=a");
    expect(where()).toBe("one /one - a");
  });

  it("reports the route of the page with the values it parsed, and which links are current", async () => {
    await start("/one");
    const current = () => JSON.parse(document.querySelector(".current")!.textContent!);
    // "/one" is the page, "/" matches only itself and "/tw" is a prefix of the name, not the path.
    expect(current()).toEqual([
      { path: "/one", pathname: "/one", params: {}, search: {} },
      true,
      false,
      false,
    ]);
    click(".to-two");
    await settle();
    // At "/two/7": "/two" is above the page, "/two/7" is the page, "/two/9" is another page.
    expect(current()).toEqual([
      { path: "/two/:id", pathname: "/two/7", params: { id: "7" }, search: {} },
      true,
      true,
      false,
      true,
    ]);
  });

  it("navigates to a route constructor with the argument it takes, replacing the history entry", async () => {
    await start("/one");
    const length = history.length;
    click(".go-route");
    await settle();
    expect(requested).toEqual(["/two/7"]);
    expect(location.pathname).toBe("/two/7");
    expect(history).toHaveLength(length);
  });

  it("navigates to a path with parameters and query, and compares interpolated paths", async () => {
    await start("/one");
    const length = history.length;
    click(".go-path");
    await settle();
    expect(requested).toEqual(["/two/7?tab=x"]);
    expect(location.pathname + location.search).toBe("/two/7?tab=x");
    expect(history).toHaveLength(length);
    expect(JSON.parse(document.querySelector(".current-path")!.textContent!)).toEqual([
      true,
      false,
    ]);
  });

  it("navigates to an address read from storage", async () => {
    await start("/one");
    localStorage.setItem("return-to", "/two/7?tab=x");
    click(".go-saved");
    await settle();
    expect(requested).toEqual(["/two/7?tab=x"]);
    expect(location.pathname + location.search).toBe("/two/7?tab=x");
  });

  it("follows a link without a page load: the next page swaps in under the layout that stays mounted", async () => {
    await start("/one");
    const shell = document.querySelector(".shell");
    click(".to-two");
    await settle();
    expect(requested).toEqual(["/two/7?tab=x"]);
    expect(where()).toBe("two /two/7 7 x");
    expect(location.pathname + location.search).toBe("/two/7?tab=x");
    expect(document.querySelector(".shell")).toBe(shell);
  });

  it("moves the address before the page renders, so its components run as the page they are on", async () => {
    await start("/one");
    click(".to-two");
    await settle();
    expect(document.querySelector(".at")?.textContent).toBe("/two/7");
  });

  it("navigates from code, and back returns to the page it came from", async () => {
    await start("/one");
    click(".go");
    await settle();
    expect(where()).toBe("two /two/9 9 -");
    history.back();
    await settle();
    expect(where()).toBe("one /one - -");
    expect(location.pathname).toBe("/one");
  });

  it("leaves what the browser must handle to the browser", async () => {
    await start("/one");
    // Seen after the router's own listener; it then stops jsdom, which cannot follow a link.
    const left: boolean[] = [];
    const observe = (event: Event) => {
      left.push(!event.defaultPrevented);
      event.preventDefault();
    };
    window.addEventListener("click", observe);
    document
      .querySelector(".to-two")!
      .dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ctrlKey: true }),
      );
    // Another origin is not the router's.
    document
      .querySelector(".away")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
    window.removeEventListener("click", observe);
    expect(left).toEqual([true, true]);
    expect(requested).toEqual([]);
  });

  it("follows a layout's new data in place", async () => {
    await start("/one");
    const shell = document.querySelector(".shell");
    expect(shell?.getAttribute("data-v")).toBe("v1");
    layoutData["/two/7"] = "v2";
    click(".to-two");
    await settle();
    expect(document.querySelector(".shell")?.getAttribute("data-v")).toBe("v2");
    // The layout reads its data where it uses it, so the same element shows the new one.
    expect(document.querySelector(".shell")).toBe(shell);
    layoutData["/two/9"] = "v2";
    click(".go-nine");
    await settle();
    expect(document.querySelector(".shell")).toBe(shell);
  });

  it("refreshes the page the browser is on, and a layout follows the data that changed with it", async () => {
    await start("/two/7");
    const shell = document.querySelector(".shell");
    const before = requested.length;
    // The server's answer is the same: the layout stays.
    click(".refresh");
    await settle();
    expect(requested).toHaveLength(before + 1);
    expect(document.querySelector(".shell")).toBe(shell);
    // The server's answer changed: the layout follows it.
    layoutData["/two/7"] = "v3";
    click(".refresh");
    await settle();
    expect(document.querySelector(".shell")?.getAttribute("data-v")).toBe("v3");
    expect(location.pathname).toBe("/two/7");
  });

  it("keeps the page and the address when the load cancelled the render", async () => {
    await start("/one");
    const before = where();
    click(".to-cancel");
    await settle();
    expect(requested).toEqual(["/cancel"]);
    expect(location.pathname).toBe("/one");
    expect(where()).toBe(before);
  });

  it("shows the page by a full load when the server's plan is not the browser's", async () => {
    await start("/one");
    const before = history.length;
    click(".to-skewed");
    await settle();
    // The payload was not used: the address did not move, a full load was asked for.
    expect(requested).toEqual(["/skewed"]);
    expect(loads).toEqual(["/skewed"]);
    expect(location.pathname).toBe("/one");
    expect(history).toHaveLength(before);
  });

  it("asks for a link's payload when the pointer is over it, and the click uses it once", async () => {
    await start("/one");
    const link = document.querySelector(".to-two")!;
    link.dispatchEvent(new Event("pointerover", { bubbles: true }));
    link.dispatchEvent(new Event("pointerover", { bubbles: true }));
    await settle();
    expect(requested).toEqual(["/two/7?tab=x"]);
    click(".to-two");
    await settle();
    // Used, not asked for again.
    expect(requested).toEqual(["/two/7?tab=x"]);
    expect(where()).toBe("two /two/7 7 x");
  });
});
