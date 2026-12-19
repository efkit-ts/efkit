import { Module } from "@efkit/core";
import {
  Layout,
  Page,
  Slot,
  UseUi,
  hashOf,
  payloadPath,
  readHave,
  reuseHeader,
} from "@efkit/ui-platform";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Note, NotePage, NoteShell, renders } from "../fixtures/retention.tsx";
import { click, open, payloadOf, settle, text } from "./support";

@Slot(Note, "Note")
class NoteSlot {}

@Layout(NoteShell, { path: "/", slots: ["Note"] })
class Shell {}

@Page(NotePage, "/note/:id")
class NoteRoute {}

@Module()
@UseUi("/", { routes: [Shell, NoteSlot, NoteRoute] })
class AppModule {}

/** What the server answers for `/note/<id>`: the page's route and params, and the slot's data by id. */
const notes: Record<string, string> = { a: "first", b: "first", c: "second" };
const payloadAt = (id: string) => ({
  ...payloadOf("/note/:id"),
  params: { id },
  context: { url: `http://localhost/note/${id}`, query: {} },
  slots: { Note: notes[id] },
});

/** What the browser asked each navigation for. */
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
      ? { ...payloadAt(id), parents: [null], sameLayouts: ["/"], slots: {} }
      : payloadAt(id);
  return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
}) as typeof fetch;

let unmount: (() => void) | undefined;

beforeEach(() => {
  renders.shell = 0;
  renders.note = 0;
});

afterEach(() => {
  unmount?.();
  unmount = undefined;
  document.body.innerHTML = "";
  asked.length = 0;
});

describe("a navigation the browser renders itself", () => {
  it("asks for the payload alone, and the page it shows is the one it renders", async () => {
    unmount = await open(AppModule, { payload: payloadAt("a"), path: "/note/a", fetch: fetcher });
    await settle();
    click(".to-b");
    await settle();
    expect(asked).toEqual(["payload"]);
    expect(text(".path")).toBe("/note/b");
  });
});

describe("a layout kept across navigations", () => {
  it("follows its slot's new data in place, and neither it nor an unchanged slot renders again", async () => {
    unmount = await open(AppModule, { payload: payloadAt("a"), path: "/note/a", fetch: fetcher });
    await settle();
    const shell = document.querySelector(".note-shell");
    const note = document.querySelector(".note");
    expect(note?.textContent).toBe("first");
    const before = { ...renders };
    click(".to-b");
    await settle();
    expect(text(".path")).toBe("/note/b");
    // The same data: the layout and the slot render nothing again.
    expect(document.querySelector(".note")).toBe(note);
    expect(renders).toEqual(before);
    click(".to-c");
    await settle();
    expect(text(".path")).toBe("/note/c");
    // New data: the slot shows it, in the layout that stayed, and it is the same element: only
    // what reads the data rendered.
    expect(text(".note")).toBe("second");
    expect(document.querySelector(".note")).toBe(note);
    expect(document.querySelector(".note-shell")).toBe(shell);
    expect(renders).toEqual({ shell: before.shell, note: before.note + 1 });
  });
});

describe("data the browser already holds", () => {
  it("is named by its validator, and a layout whose validator matched is not sent again", async () => {
    unmount = await open(AppModule, { payload: payloadAt("a"), path: "/note/a", fetch: fetcher });
    await settle();
    const shell = document.querySelector(".note-shell");
    document.querySelector(".to-b")!.setAttribute("href", "/note/d");
    click(".to-b");
    await settle();
    // The layout's data and its slot's, as the browser holds them, are what it validates by.
    expect(said?.etags.get("layout:/")).toBe(hashOf([undefined, { Note: "first" }]));
    expect(text(".path")).toBe("/note/d");
    // The server left them out; the page shows what the browser held.
    expect(text(".note")).toBe("first");
    expect(document.querySelector(".note-shell")).toBe(shell);
  });
});
