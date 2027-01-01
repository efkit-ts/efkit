import { Module } from "@efkit/core";
import {
  Layout,
  Page,
  UseUi,
  behindHeader,
  levelKey,
  payloadPath,
  readHave,
  reuseHeader,
} from "@efkit/ui-platform";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BoardHost, Detail, Dialog, DialogShell, Frame, ListHost } from "../fixtures/nested.tsx";
import { click, open, text } from "./support";

@Page(ListHost, { path: "/list", slots: ["detail"], head: { title: "List" } })
class ListPage {}

@Page(Detail, {
  path: "/list/:id",
  asSlot: "detail",
  head: ({ params }) => ({
    title: `Item ${params.id}`,
    meta: [{ name: "robots", content: "noindex" }],
  }),
})
class DetailPage {}

@Module()
@UseUi("/", { routes: [ListPage, DetailPage] })
class AppModule {}

@Layout(DialogShell, { path: "/board", slots: ["dialog"] })
class BoardShell {}

@Page(BoardHost, "/board")
class BoardPage {}

@Page(Dialog, { path: "/board/share", asSlot: "dialog" })
class SharePage {}

@Module()
@UseUi("/", { routes: [BoardShell, BoardPage, SharePage] })
class BoardApp {}

@Layout(DialogShell, { path: "/", slots: ["dialog"] })
class RootShell {}

@Layout(Frame, "/board")
class BoardFrame {}

@Page(Dialog, { path: "/policies/:doc", asSlot: "dialog", behind: "shown" })
class PolicyPage {}

@Module()
@UseUi("/", { routes: [RootShell, BoardFrame, BoardPage, PolicyPage] })
class ShownApp {}

const settleSlow = () => new Promise((resolve) => setTimeout(resolve, 30));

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
    background: { path: "/list", params: {}, ...(reused ? {} : { data: "rows" }) },
    ...(reused ? { reused: [key] } : {}),
    parents: [],
    context: context(`/list/${id}`),
    slots: {},
  };
};

/** What the browser asked the server, and which pages it said it holds. */
const asked: { readonly path: string; readonly held: string | null }[] = [];

const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const requested = new URL(input instanceof Request ? input.url : String(input));
  // The browser asks for the page's payload; the page is the rest of the address.
  const url = new URL(`/${requested.pathname.slice(payloadPath.length)}`, requested);
  if (url.pathname.startsWith("/board")) {
    const share = url.pathname === "/board/share";
    const body = {
      path: share ? "/board/share" : "/board",
      params: {},
      data: share ? "share it" : "rows",
      ...(share ? { background: { path: "/board", params: {}, data: "rows" } } : {}),
      parents: [null],
      context: context(url.pathname),
      slots: {},
    };
    return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  }
  const header = new Headers(init?.headers).get(reuseHeader);
  asked.push({ path: url.pathname, held: header });
  const held = readHave(header).skip;
  const detail = /^\/list\/(\d+)$/.exec(url.pathname);
  const body = detail ? detailPage(detail[1]!, held) : listPage(url.pathname);
  return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
}) as typeof fetch;

/** What the browser asked for a page over the page it shows, and the page behind it named. */
const behindAsked: { readonly path: string; readonly behind: string | null }[] = [];

/** The board under its frame, and the policy over whatever page the browser names. */
const shownFetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const requested = new URL(input instanceof Request ? input.url : String(input));
  const url = new URL(`/${requested.pathname.slice(payloadPath.length)}`, requested);
  const headers = new Headers(init?.headers);
  const behind = headers.get(behindHeader);
  behindAsked.push({ path: url.pathname, behind });
  const boardKey = levelKey("/board", {}, "");
  const reused = readHave(headers.get(reuseHeader)).skip.has(boardKey);
  const body =
    url.pathname === "/board"
      ? { path: "/board", params: {}, data: "rows", parents: [null, null] }
      : {
          path: "/policies/:doc",
          params: { doc: "terms" },
          data: "terms text",
          ...(behind === "/board"
            ? {
                background: {
                  path: "/board",
                  params: {},
                  address: "/board",
                  ...(reused ? {} : { data: "rows" }),
                },
                ...(reused ? { reused: [boardKey] } : {}),
                parents: [null, null],
              }
            : { parents: [null] }),
        };
  return new Response(JSON.stringify({ ...body, context: context(url.pathname), slots: {} }), {
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

let unmount: (() => void) | undefined;

async function start(
  path: string,
  payload: object,
  app: typeof AppModule = AppModule,
  fetch: typeof globalThis.fetch = fetcher,
) {
  unmount = await open(app, { payload: payload as never, path, fetch });
  await settleSlow();
}

afterEach(() => {
  unmount?.();
  unmount = undefined;
  document.body.innerHTML = "";
  asked.length = 0;
  behindAsked.length = 0;
});

describe("a slot page", () => {
  it("keeps the host mounted, with its state and data, while the slot page comes and goes", async () => {
    await start("/list", listPage());
    click(".count");
    click(".count");
    await settleSlow();
    const host = document.querySelector(".host");
    expect(text(".count")).toBe("2");
    expect(document.querySelector(".modal")).toBeNull();

    click(".to-two");
    await settleSlow();
    // The browser named the list it holds, and the server's answer left its data out.
    expect(asked.at(-1)).toEqual({ path: "/list/2", held: expect.stringContaining("%2Flist") });
    expect(document.querySelector(".host")).toBe(host);
    expect(text(".count")).toBe("2");
    expect(text(".rows")).toBe("rows");
    expect(text(".modal .detail-id")).toBe("2");
    expect(text(".modal .detail-data")).toBe("detail 2");

    click(".close");
    await settleSlow();
    expect(document.querySelector(".host")).toBe(host);
    expect(text(".count")).toBe("2");
    expect(text(".rows")).toBe("rows");
    expect(document.querySelector(".modal")).toBeNull();
  });

  it("shows the page behind without asking the server when the slot page closes", async () => {
    await start("/list", listPage());
    click(".count");
    click(".to-two");
    await settleSlow();
    const host = document.querySelector(".host");
    asked.length = 0;

    // Hovering the link does not ask for a page the browser already shows.
    document
      .querySelector(".close")!
      .dispatchEvent(new MouseEvent("pointerover", { bubbles: true, cancelable: true }));
    await settleSlow();
    click(".close");
    await settleSlow();
    expect(asked).toEqual([]);
    expect(location.pathname).toBe("/list");
    expect(document.querySelector(".modal")).toBeNull();
    expect(document.querySelector(".host")).toBe(host);
    expect(text(".count")).toBe("1");
    expect(text(".rows")).toBe("rows");
    expect(JSON.parse(text(".route")!)[0]).toMatchObject({ path: "/list", pathname: "/list" });
  });

  it("keeps its last page in the element a host holds after it closes", async () => {
    await start("/list", listPage());
    expect(text(".leaving")).toBe("");
    const place = document.querySelector(".leaving");
    click(".to-two");
    await settleSlow();
    click(".close");
    await settleSlow();
    expect(document.querySelector(".modal")).toBeNull();
    expect(document.querySelector(".leaving")).toBe(place);
    expect(text(".leaving .detail-id")).toBe("2");
    expect(text(".leaving .detail-data")).toBe("detail 2");
  });

  it("keeps the window's scroll while it opens, switches and closes over the page behind", async () => {
    await start("/list", listPage());
    const scrollTo = vi.spyOn(window, "scrollTo");
    click(".to-two");
    await settleSlow();
    click(".to-three");
    await settleSlow();
    click(".close");
    await settleSlow();
    expect(location.pathname).toBe("/list");
    expect(scrollTo).not.toHaveBeenCalled();
    scrollTo.mockRestore();
  });

  it("writes its page's head, and the head of the page behind when it closes", async () => {
    await start("/list", listPage());
    const head = () =>
      [...document.head.querySelectorAll("[data-efkit-head]")].map((tag) => tag.outerHTML);
    click(".to-two");
    await settleSlow();
    expect(head()).toEqual([
      '<title data-efkit-head="">Item 2</title>',
      '<meta data-efkit-head="" name="robots" content="noindex">',
    ]);
    expect(document.title).toBe("Item 2");

    click(".close");
    await settleSlow();
    expect(head()).toEqual(['<title data-efkit-head="">List</title>']);
  });

  it("asks the server again when the page behind read the request", async () => {
    await start(
      "/list/2",
      { ...detailPage("2", new Set()), volatile: [levelKey("/list", {}, "")] },
      AppModule,
    );
    asked.length = 0;
    click(".close");
    await settleSlow();
    expect(asked.map(({ path }) => path)).toEqual(["/list"]);
    expect(document.querySelector(".modal")).toBeNull();
  });

  it("follows the slot page's new params and data in place", async () => {
    await start("/list/2", { ...detailPage("2", new Set()), context: context("/list/2") });
    const detail = document.querySelector(".detail");
    click(".detail-count");
    await settleSlow();
    expect(text(".detail-count")).toBe("1");

    click(".to-three");
    await settleSlow();
    expect(document.querySelector(".detail")).toBe(detail);
    expect(text(".detail-id")).toBe("3");
    expect(text(".detail-data")).toBe("detail 3");
    expect(text(".detail-count")).toBe("1");
  });

  it("loads every page again on a refresh: the server is told the browser holds nothing", async () => {
    await start("/list", listPage());
    click(".to-two");
    await settleSlow();
    asked.length = 0;
    click(".refresh");
    await settleSlow();
    expect(asked).toEqual([{ path: "/list/2", held: null }]);
    expect(text(".rows")).toBe("rows");
  });

  it("does not name a host whose load read the request", async () => {
    await start("/list", { ...listPage(), volatile: [levelKey("/list", {}, "")] });
    click(".to-two");
    await settleSlow();
    // It is named by its validator only: the server must run its load.
    expect(readHave(asked.at(-1)!.held).skip.has(levelKey("/list", {}, ""))).toBe(false);
    expect(readHave(asked.at(-1)!.held).etags.has(levelKey("/list", {}, ""))).toBe(true);
  });

  it("is rendered by a layout that lists its name, over the page behind it, which stays", async () => {
    await start(
      "/board",
      {
        path: "/board",
        params: {},
        data: "rows",
        parents: [null],
        context: context("/board"),
        slots: {},
      },
      BoardApp,
    );
    click(".board-count");
    await settleSlow();
    const board = document.querySelector(".board");
    expect(text(".board-count")).toBe("1");
    expect(document.querySelector(".dialog")).toBeNull();

    click(".to-share");
    await settleSlow();
    expect(document.querySelector(".board")).toBe(board);
    expect(text(".board-count")).toBe("1");
    expect(text(".dialog .dialog-text")).toContain("share it");

    click(".dialog-close");
    await settleSlow();
    expect(document.querySelector(".board")).toBe(board);
    expect(document.querySelector(".dialog")).toBeNull();
    expect(text(".board-count")).toBe("1");
  });

  it("declared behind: shown, opens over the page on screen, which stays mounted under its own layouts", async () => {
    await start(
      "/board",
      {
        path: "/board",
        params: {},
        data: "rows",
        parents: [null, null],
        context: context("/board"),
        slots: {},
      },
      ShownApp,
      shownFetcher,
    );
    const scrollTo = vi.spyOn(window, "scrollTo");
    click(".board-count");
    click(".frame-count");
    await settleSlow();
    const board = document.querySelector(".board");
    const frame = document.querySelector(".frame");

    click(".to-policy");
    await settleSlow();
    expect(behindAsked).toEqual([{ path: "/policies/terms", behind: "/board" }]);
    expect(document.querySelector(".board")).toBe(board);
    expect(document.querySelector(".frame")).toBe(frame);
    expect(text(".board-count")).toBe("1");
    expect(text(".frame-count")).toBe("1");
    expect(text(".board-rows")).toBe("rows");
    expect(text(".dialog .dialog-text")).toContain("terms text");

    click(".dialog-close");
    await settleSlow();
    expect(behindAsked).toHaveLength(1);
    expect(location.pathname).toBe("/board");
    expect(document.querySelector(".dialog")).toBeNull();
    expect(document.querySelector(".board")).toBe(board);
    expect(document.querySelector(".frame")).toBe(frame);
    expect(text(".board-count")).toBe("1");
    expect(scrollTo).not.toHaveBeenCalled();
    scrollTo.mockRestore();
  });

  it("reports the slot page's route to the router, and the page behind it as current", async () => {
    await start("/list", listPage());
    const route = () => JSON.parse(text(".route")!);
    expect(route()).toEqual([
      { path: "/list", pathname: "/list", params: {}, search: {} },
      true,
      true,
    ]);
    click(".to-two");
    await settleSlow();
    // The matched page is the slot page; its route is registered and typed like any other.
    expect(route()).toEqual([
      { path: "/list/:id", pathname: "/list/2", params: { id: "2" }, search: {} },
      true,
      false,
    ]);
  });
});
