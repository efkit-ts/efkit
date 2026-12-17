import { Module } from "@efkit/core";
import {
  Layout,
  Page,
  Slot,
  UseUi,
  hashOf,
  payloadId,
  payloadPath,
  readHave,
  reuseHeader,
  rootId,
} from "@efkit/ui-platform";
import { Layer } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { mountUi } from "../../src/client/mount-ui.js";
import { Note, NotePage, NoteShell } from "../fixtures/hydration.tsrx";

@Slot(Note, "Note")
class NoteSlot {}

@Layout(NoteShell, { path: "/", slots: ["Note"] })
class Shell {}

@Page(NotePage, "/note/:id")
class NoteRoute {}

@Module()
@UseUi("/", { routes: [Shell, NoteSlot, NoteRoute] })
class AppModule {}

const settle = () => new Promise((resolve) => setTimeout(resolve, 40));

/** What the server answers for `/note/<id>`: the slot's data by id. */
const notes: Record<string, string> = { a: "first", b: "first", c: "second" };
const payloadOf = (id: string) => {
  return {
    path: "/note/:id",
    params: { id },
    data: undefined,
    parents: [undefined],
    context: { url: `http://localhost/note/${id}`, query: {} },
    slots: { Note: notes[id] },
  };
};
const documentOf = (id: string) =>
  `<!doctype html><script id="${payloadId}" type="application/json">${JSON.stringify(payloadOf(id))}</script><div id="${rootId}"></div>`;
/** What the browser asked each navigation for: the payload alone, as the server answers it. */
const asked: string[] = [];
/** What the browser said it held on its last navigation. */
let said: ReturnType<typeof readHave> | undefined;
const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const id = url.pathname.split("/").pop()!;
  asked.push(url.pathname.startsWith(payloadPath) ? "payload" : "document");
  said = readHave(new Headers(init?.headers).get(reuseHeader));
  // `d` answers as a server does for a layout whose validator matched: the layout's data is left out.
  const body =
    id === "d"
      ? { ...payloadOf(id), parents: [null], sameLayouts: ["/"], slots: {} }
      : payloadOf(id);
  return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
}) as typeof fetch;

const loads: string[] = [];
let unmount: (() => void) | undefined;
afterEach(() => {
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
    fullLoad: (target) => void loads.push(target.pathname),
  });
  await settle();
}

describe("a navigation the browser renders itself", () => {
  it("asks for the payload alone, and the page it shows is the one it renders", async () => {
    await start("a");
    click(".to-b");
    await settle();
    expect(asked).toEqual(["payload"]);
    expect(document.querySelector(".path")?.textContent).toBe("/note/b");
  });
});

describe("a layout kept across navigations", () => {
  it("follows its slot's new data in place, and the layout stays", async () => {
    await start("a");
    const shell = document.querySelector(".note-shell");
    const note = document.querySelector(".note");
    expect(note?.textContent).toBe("first");
    click(".to-b");
    await settle();
    expect(document.querySelector(".path")?.textContent).toBe("/note/b");
    // The same data: the slot is not rendered again either.
    expect(document.querySelector(".note")).toBe(note);
    click(".to-c");
    await settle();
    expect(document.querySelector(".path")?.textContent).toBe("/note/c");
    // New data: the slot shows it, in the layout that stayed, and it is the same element: only what
    // reads the data changed.
    expect(document.querySelector(".note")?.textContent).toBe("second");
    expect(document.querySelector(".note")).toBe(note);
    expect(document.querySelector(".note-shell")).toBe(shell);
  });
});

describe("data the browser already holds", () => {
  it("is named by its validator, and a layout whose validator matched is not sent again", async () => {
    await start("a");
    const shell = document.querySelector(".note-shell");
    document.querySelector(".to-b")!.setAttribute("href", "/note/d");
    click(".to-b");
    await settle();
    // The layout's data and its slot's, as the browser holds them, are what it validates by.
    expect(said?.etags.get("layout:/")).toBe(hashOf([undefined, { Note: "first" }]));
    expect(document.querySelector(".path")?.textContent).toBe("/note/d");
    // The server left them out; the page shows what the browser held.
    expect(document.querySelector(".note")?.textContent).toBe("first");
    expect(document.querySelector(".note-shell")).toBe(shell);
  });
});
