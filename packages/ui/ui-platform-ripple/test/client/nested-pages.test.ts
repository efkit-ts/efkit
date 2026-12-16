import { Module } from "@efkit/core";
import { Page, UseUi, levelKey, payloadId, reuseHeader, rootId } from "@efkit/ui-platform";
import { Layer } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { mountUi } from "../../src/client/mount-ui.js";
import { Detail, ListHost } from "../fixtures/nested.tsrx";

@Page(ListHost, "/list")
class ListPage {}

@Page(Detail, { path: "/list/:id", slot: "detail" })
class DetailPage {}

@Module()
@UseUi({ path: "/", routes: [ListPage, DetailPage] })
class AppModule {}

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

const context = (path: string) => ({ url: `http://localhost${path}`, query: {} });

/** The list's payload when it is the page. */
const listPage = (path = "/list") => ({
  path: "/list",
  params: {},
  data: "rows",
  parents: [],
  context: context(path),
  slots: {},
});

/** The payload for the detail over the list: the server leaves the list's data out when told the browser holds it. */
const detailPage = (id: string, held: ReadonlySet<string>) => {
  const key = levelKey("/list", {}, "");
  const reused = held.has(key);
  return {
    path: "/list/:id",
    params: { id },
    data: `detail ${id}`,
    host: { path: "/list", params: {}, ...(reused ? {} : { data: "rows" }) },
    ...(reused ? { reused: [key] } : {}),
    parents: [],
    context: context(`/list/${id}`),
    slots: {},
  };
};

/** What the browser asked the server, and which pages it said it holds. */
const asked: { readonly path: string; readonly held: string | null }[] = [];

const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const header = new Headers(init?.headers).get(reuseHeader);
  asked.push({ path: url.pathname, held: header });
  const held = new Set<string>(header ? JSON.parse(decodeURIComponent(header)) : []);
  const detail = /^\/list\/(\d+)$/.exec(url.pathname);
  const body = detail ? detailPage(detail[1]!, held) : listPage(url.pathname);
  return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
}) as typeof fetch;

let unmount: (() => void) | undefined;

async function start(path: string, payload: object) {
  history.replaceState(null, "", path);
  document.body.innerHTML = `<script id="${payloadId}" type="application/json">${JSON.stringify(payload)}</script><div id="${rootId}"></div>`;
  unmount = await mountUi(AppModule, {
    target: document.getElementById(rootId)!,
    layer: Layer.empty,
    fetch: fetcher,
  });
  await settle();
}

afterEach(() => {
  unmount?.();
  unmount = undefined;
  document.body.innerHTML = "";
  asked.length = 0;
});

const click = (selector: string) =>
  document
    .querySelector(selector)!
    .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
const text = (selector: string) => document.querySelector(selector)?.textContent;

describe("a slot page", () => {
  it("keeps the host mounted, with its state and data, while the slot page comes and goes", async () => {
    await start("/list", listPage());
    click(".count");
    click(".count");
    await settle();
    const host = document.querySelector(".host");
    expect(text(".count")).toBe("2");
    expect(document.querySelector(".modal")).toBeNull();

    click(".to-two");
    await settle();
    // The browser named the list it holds, and the server's answer left its data out.
    expect(asked.at(-1)).toEqual({ path: "/list/2", held: expect.stringContaining("%2Flist") });
    expect(document.querySelector(".host")).toBe(host);
    expect(text(".count")).toBe("2");
    expect(text(".rows")).toBe("rows");
    expect(text(".modal .detail-id")).toBe("2");
    expect(text(".modal .detail-data")).toBe("detail 2");

    click(".close");
    await settle();
    expect(document.querySelector(".host")).toBe(host);
    expect(text(".count")).toBe("2");
    expect(text(".rows")).toBe("rows");
    expect(document.querySelector(".modal")).toBeNull();
  });

  it("follows the slot page's new params and data in place", async () => {
    await start("/list/2", { ...detailPage("2", new Set()), context: context("/list/2") });
    const detail = document.querySelector(".detail");
    click(".detail-count");
    await settle();
    expect(text(".detail-count")).toBe("1");

    click(".to-three");
    await settle();
    expect(document.querySelector(".detail")).toBe(detail);
    expect(text(".detail-id")).toBe("3");
    expect(text(".detail-data")).toBe("detail 3");
    expect(text(".detail-count")).toBe("1");
  });

  it("loads every page again on a refresh: the server is told the browser holds nothing", async () => {
    await start("/list", listPage());
    click(".to-two");
    await settle();
    asked.length = 0;
    click(".refresh");
    await settle();
    expect(asked).toEqual([{ path: "/list/2", held: null }]);
    expect(text(".rows")).toBe("rows");
  });

  it("does not name a host whose load read the request", async () => {
    await start("/list", { ...listPage(), volatile: [levelKey("/list", {}, "")] });
    click(".to-two");
    await settle();
    expect(asked.at(-1)).toEqual({ path: "/list/2", held: null });
  });
});
