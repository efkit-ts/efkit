import { Module } from "@efkit/core";
import { Layout, Page, UseUi, payloadPath, readHave, reuseHeader } from "@efkit/ui-platform";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Nav, RouterOne, RouterTwo, renders } from "../fixtures/routing.tsx";
import { click, fullLoads, open, payloadOf, settle, text } from "./support";

@Layout(Nav, { path: "/" })
class NavLayout {}

@Page(RouterOne, "/one")
class One {}

@Page(RouterTwo, "/two/:id")
class Two {}

@Module()
@UseUi("/", { routes: [NavLayout, One, Two] })
class AppModule {}

/** What the browser asked the server, and which pages it said it holds. */
const asked: { readonly path: string; readonly held: string | null }[] = [];

const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const address = `/${url.pathname.slice(payloadPath.length)}${url.search}`;
  asked.push({ path: address, held: new Headers(init?.headers).get(reuseHeader) ?? null });
  const id = /^\/two\/(\d+)$/.exec(url.pathname.slice(payloadPath.length - 1))?.[1];
  return new Response(
    JSON.stringify({
      ...payloadOf(id ? "/two/:id" : "/one", 1),
      ...(id ? { params: { id } } : {}),
      context: { url: `http://localhost${address}`, query: {} },
    }),
    { headers: { "content-type": "application/json" } },
  );
}) as typeof fetch;

let unmount: (() => void) | undefined;

beforeEach(() => {
  renders.reading = 0;
  renders.plain = 0;
});

afterEach(() => {
  unmount?.();
  unmount = undefined;
  document.body.innerHTML = "";
  asked.length = 0;
  fullLoads();
});

describe("the router of a page", () => {
  it("renders again a component that reads it when it moves, and not one that does not", async () => {
    unmount = await open(AppModule, { payload: payloadOf("/one"), fetch: fetcher });
    await settle();
    const before = { ...renders };
    click(".to-two");
    await settle();
    expect(location.pathname).toBe("/two/7");
    expect(text(".reading")).toBe("at /two/7");
    expect(renders.reading).toBe(before.reading + 1);
    expect(renders.plain).toBe(before.plain);
  });

  it("reports the page's route, its params and its query, and what is current", async () => {
    unmount = await open(AppModule, { payload: payloadOf("/one"), fetch: fetcher });
    await settle();
    expect(text(".where")).toBe("one /one - -");
    // The root is current only at itself, so `/one` is under no other route.
    expect(JSON.parse(text(".current")!)).toEqual([
      { path: "/one", pathname: "/one", params: {}, search: {} },
      true,
      false,
      false,
    ]);
    click(".to-two");
    await settle();
    // The address a component reads as the page renders is the one it moved to.
    expect(text(".at")).toBe("/two/7");
    expect(text(".where")).toBe("two /two/7 7 x");
    expect(JSON.parse(text(".current")!)).toEqual([true, true, false, true]);
  });

  it("moves by a path with its params, and replaces the entry when asked", async () => {
    unmount = await open(AppModule, { payload: payloadOf("/one"), fetch: fetcher });
    await settle();
    const entries = history.length;
    click(".go-path");
    await settle();
    expect(`${location.pathname}${location.search}`).toBe("/two/7?tab=x");
    expect(history).toHaveLength(entries);
    click(".go-nine");
    await settle();
    expect(location.pathname).toBe("/two/9");
    expect(text(".where")).toBe("two /two/9 9 -");
    expect(history).toHaveLength(entries + 1);
  });

  it("moves by a route constructor, with the argument it takes", async () => {
    unmount = await open(AppModule, { payload: payloadOf("/one"), fetch: fetcher });
    await settle();
    const entries = history.length;
    click(".go-route");
    await settle();
    expect(location.pathname).toBe("/two/7");
    expect(text(".where")).toBe("two /two/7 7 -");
    expect(history).toHaveLength(entries);
  });

  it("loads the page again on a refresh, telling the server the browser holds nothing", async () => {
    unmount = await open(AppModule, {
      payload: {
        ...payloadOf("/two/:id"),
        params: { id: "7" },
        context: { url: "http://localhost/two/7", query: {} },
      },
      path: "/two/7",
      fetch: fetcher,
    });
    await settle();
    click(".refresh");
    await settle();
    expect(asked.at(-1)).toEqual({ path: "/two/7", held: null });
    expect(readHave(asked.at(-1)!.held).skip.size).toBe(0);
  });

  it("leaves a link to another origin to the browser", async () => {
    unmount = await open(AppModule, { payload: payloadOf("/one"), fetch: fetcher });
    await settle();
    // jsdom implements no navigation, which is the browser's own: the router neither fetches nor loads.
    const consoleError = console.error;
    console.error = () => undefined;
    try {
      click(".away");
      await settle();
    } finally {
      console.error = consoleError;
    }
    expect(asked).toEqual([]);
    expect(fullLoads()).toEqual([]);
    expect(location.pathname).toBe("/one");
  });
});
