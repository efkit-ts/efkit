import { Module } from "@efkit/core";
import { Layout, Page, Slot, UseUi, payloadId, rootId } from "@efkit/ui-platform";
import { Layer } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { mountUi } from "../../src/client/mount-ui.js";
import { Note, NotePage, NoteShell } from "../fixtures/hydration.tsrx";

@Slot(Note)
class NoteSlot {}

@Layout(NoteShell, { path: "/", slots: [NoteSlot] })
class Shell {}

@Page(NotePage, "/note/:id")
class NoteRoute {}

@Module()
@UseUi({ path: "/", routes: [Shell, NoteRoute] })
class AppModule {}

const settle = () => new Promise((resolve) => setTimeout(resolve, 40));

/** What the server answers for `/note/<id>`: the slot's data by id, and the slot off for `off`. */
const notes: Record<string, { note?: string; off?: boolean }> = {
  a: { note: "first" },
  b: { note: "first" },
  c: { note: "second" },
  off: { off: true },
};
const payloadOf = (id: string) => {
  const { note, off } = notes[id]!;
  return {
    path: "/note/:id",
    params: { id },
    data: undefined,
    parents: [undefined],
    context: { url: `http://localhost/note/${id}`, query: {} },
    slotNames: [["Note"], []],
    ...(off ? { inactive: [["Note"], []], slots: {} } : { slots: { Note: note } }),
  };
};
const documentOf = (id: string) =>
  `<!doctype html><script id="${payloadId}" type="application/json">${JSON.stringify(payloadOf(id))}</script><div id="${rootId}"></div>`;
/** What the browser asked each navigation for: the payload alone, as the server answers it. */
const asked: (string | null)[] = [];
const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const id = url.pathname.split("/").pop()!;
  const header = new Headers(init?.headers).get("x-efkit-navigation");
  asked.push(header);
  return header === "payload"
    ? new Response(JSON.stringify(payloadOf(id)), {
        headers: { "content-type": "application/json" },
      })
    : new Response(documentOf(id), { headers: { "content-type": "text/html" } });
}) as typeof fetch;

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
    // New data: the slot shows it, in the layout that stayed.
    expect(document.querySelector(".note")?.textContent).toBe("second");
    expect(document.querySelector(".note-shell")).toBe(shell);
  });

  it("starts again when it is given other slots", async () => {
    await start("a");
    const shell = document.querySelector(".note-shell");
    click(".to-off");
    await settle();
    expect(document.querySelector(".path")?.textContent).toBe("/note/off");
    expect(document.querySelector(".note")).toBeNull();
    expect(document.querySelector(".note-shell")).not.toBe(shell);
  });

  it("does not make a slot the server did not give", async () => {
    await start("off");
    expect(document.querySelector(".note")).toBeNull();
    expect(document.querySelector(".path")?.textContent).toBe("/note/off");
  });
});
