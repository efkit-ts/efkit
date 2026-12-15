import { Module } from "@efkit/core";
import { Layout, Page, Slot, UseUi, uiPayloadId, uiRootId } from "@efkit/ui-platform";
import { Layer } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { mountUi } from "../../src/client/mount-ui.js";
import { HydratePage, NoticeHost, NoticeText } from "../fixtures/hydration.tsrx";

/** What a minifier does to a class: the name is a letter. */
const renamed = <T extends { new (): object }>(klass: T, name: string): T =>
  Object.defineProperty(klass, "name", { value: name });

class NoticeSlot {}
Slot(NoticeText)(renamed(NoticeSlot, "q"));

class HostLayout {}
Layout(NoticeHost, { path: "/", slots: [renamed(NoticeSlot, "q")] })(renamed(HostLayout, "w"));

class HostPage {}
Page(HydratePage, "/hydrate")(HostPage);

@Module()
@UseUi({ routes: [HostLayout, HostPage] })
class AppModule {}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("a slot in a browser whose class names were renamed", () => {
  it("is rendered under the name the server gave it, which is the name the host reads", async () => {
    // The server's names are the ones written: `Notice`, not `q`.
    const payload = {
      path: "/hydrate",
      params: {},
      data: 0,
      parents: [null],
      context: { url: "http://localhost/hydrate", query: {} },
      slots: { Notice: "n" },
      slotNames: [["Notice"], []],
    };
    document.body.innerHTML = `<script id="${uiPayloadId}" type="application/json">${JSON.stringify(payload)}</script><div id="${uiRootId}"></div>`;
    const unmount = await mountUi(AppModule, {
      target: document.getElementById(uiRootId)!,
      layer: Layer.empty,
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(document.querySelector(".host .notice")?.textContent).toBe("from the slot");
    unmount();
  });
});
