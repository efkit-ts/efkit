import { Module } from "@efkit/core";
import { Layout, Page, Slot, UseUi, payloadId, rootId } from "@efkit/ui-platform";
import { Layer } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { mountUi } from "../../src/client/mount-ui.js";
import { Note, NotePage, NoteShell } from "../fixtures/hydration.tsrx";

@Slot(Note)
class NoteSlot {}

@Layout(NoteShell, { path: "/", slots: [NoteSlot], reload: "once" })
class Shell {}

@Page(NotePage, "/note/:id")
class NoteRoute {}

@Module()
@UseUi({ path: "/", routes: [Shell, NoteRoute] })
class AppModule {}

const settle = () => new Promise((resolve) => setTimeout(resolve, 40));

/** What the server holds for the layout's slot now: it changes between the loads of a test. */
let motto = "first";
const asked: { held: string | null; navigation: string | null }[] = [];

const answer = (id: string, held: boolean) => ({
  path: "/note/:id",
  params: { id },
  data: undefined,
  // A layout the browser holds is not loaded: the server says so and sends nothing of it.
  parents: [held ? null : "layout"],
  context: { url: `http://localhost/note/${id}`, query: {} },
  slotNames: [["Note"], []],
  slots: held ? {} : { Note: motto },
  ...(held ? { kept: [0] } : {}),
});
const documentOf = (id: string) =>
  `<!doctype html><script id="${payloadId}" type="application/json">${JSON.stringify(answer(id, false))}</script><div id="${rootId}"></div>`;
const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const headers = new Headers(init?.headers);
  const held = headers.get("x-efkit-held");
  asked.push({ held, navigation: headers.get("x-efkit-navigation") });
  const body = JSON.stringify(answer(url.pathname.split("/").pop()!, held === "/"));
  return new Response(body, { headers: { "content-type": "application/json" } });
}) as typeof fetch;

let unmount: (() => void) | undefined;
afterEach(() => {
  motto = "first";
  asked.length = 0;
  unmount?.();
  document.body.innerHTML = "";
});
const click = (selector: string) =>
  document
    .querySelector(selector)!
    .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));

async function start(id: string) {
  history.replaceState(null, "", `/note/${id}`);
  document.body.innerHTML = documentOf(id).replace(/^.*<script/, "<script");
  unmount = await mountUi(AppModule, {
    target: document.getElementById(rootId)!,
    layer: Layer.empty,
    fetch: fetcher,
  });
  await settle();
}

describe("a layout that loads once", () => {
  it("is kept by a navigation, which says it holds it, with the data it had", async () => {
    await start("a");
    const shell = document.querySelector(".note-shell");
    motto = "second";
    click(".to-b");
    await settle();
    expect(asked).toEqual([{ held: "/", navigation: "payload" }]);
    expect(document.querySelector(".path")?.textContent).toBe("/note/b");
    // The server changed the motto, but the layout was not loaded: the browser's copy stays.
    expect(document.querySelector(".note")?.textContent).toBe("first");
    expect(document.querySelector(".note-shell")).toBe(shell);
  });

  it("is loaded again by refresh, which holds nothing", async () => {
    await start("a");
    motto = "second";
    click(".refresh");
    await settle();
    expect(asked).toEqual([{ held: null, navigation: "payload" }]);
    expect(document.querySelector(".note")?.textContent).toBe("second");
  });
});
