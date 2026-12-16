import type {
  LayoutInput,
  LayoutModule,
  PageInput,
  PageModule,
  SlotModule,
} from "@efkit/ui-platform";
import { Module } from "@efkit/core";
import { Layout, Page, Slot, UseUi } from "@efkit/ui-platform";
import { RippleUiPlatform } from "@efkit/ui-platform-ripple";
import { describe, expect, it } from "vitest";
import { AppLayout, UserDetail, UserPage } from "../fixtures/app.tsrx";
import { serve } from "./serve";

const loads: string[] = [];
const seen: { parents?: readonly unknown[] } = {};

@Slot(UserDetail)
class MottoSlot implements SlotModule<string> {
  *load() {
    loads.push("slot");
    return "motto";
  }
}

/** Costly and rarely changing: it loads when the browser first has it, not for each navigation. */
@Layout(AppLayout, { path: "/", slots: [MottoSlot], reload: "once" })
class OnceLayout implements LayoutModule<string> {
  *load(_input: LayoutInput) {
    loads.push("layout");
    return "once";
  }
}

@Page(UserPage, "/users/:id")
class UsersPage implements PageModule<string> {
  *load(input: PageInput) {
    loads.push("page");
    seen.parents = input.parents;
    return `user:${input.params.id}`;
  }
}

@Module()
@UseUi({ path: "/", routes: [OnceLayout, UsersPage] })
class AppModule {}

const payloadHeaders = { "x-efkit-navigation": "payload" };
const payloadOf = (body: string) => JSON.parse(body);

describe("a layout that loads once", () => {
  it("is loaded for a request that does not hold it", async () => {
    loads.length = 0;
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      const first = payloadOf((await app.get("/users/1", payloadHeaders)).body);
      expect(loads).toEqual(expect.arrayContaining(["layout", "slot", "page"]));
      expect(first.kept).toBeUndefined();
      expect(first.parents).toEqual(["once"]);
    } finally {
      await app.close();
    }
  });

  it("is not loaded again, nor its slots, when the browser says it holds the layout", async () => {
    loads.length = 0;
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      const response = await app.get("/users/2", { ...payloadHeaders, "x-efkit-held": "/" });
      expect(loads).toEqual(["page"]);
      const payload = payloadOf(response.body);
      expect(payload.kept).toEqual([0]);
      expect(payload.data).toBe("user:2");
      // The page's own load() sees nothing of the layout it was not given.
      expect(seen.parents).toEqual([undefined]);
    } finally {
      await app.close();
    }
  });

  it("is loaded when it is not a payload request, since a document renders every layout", async () => {
    loads.length = 0;
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      await app.get("/users/3", { "x-efkit-held": "/" });
      expect(loads).toEqual(expect.arrayContaining(["layout", "slot", "page"]));
    } finally {
      await app.close();
    }
  });
});
