import type {
  LayoutInput,
  LayoutModule,
  PageInput,
  PageModule,
  SlotInput,
  SlotModule,
} from "@efkit/ui-platform";
import { Module } from "@efkit/core";
import { Layout, Page, Slot, UseUi } from "@efkit/ui-platform";
import { RippleUiPlatform } from "@efkit/ui-platform-ripple";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { AppLayout, UserDetail, UserPage } from "../fixtures/app.tsrx";
import { Boom } from "../fixtures/request.tsrx";
import { serve } from "./serve";

const events: string[] = [];
const seen: { layout?: LayoutInput } = {};

@Layout(AppLayout, "/")
class RootLayout implements LayoutModule<string> {
  *load(input: LayoutInput) {
    events.push("layout");
    seen.layout = input;
    return "layout";
  }
}

/** Active only for a page that has an id: the others do not load it and do not render it. */
@Slot(UserDetail, { when: ({ params }: SlotInput) => params.id !== undefined })
class UserDetailSlot implements SlotModule<string> {
  *load({ params }: SlotInput) {
    events.push("slot:start");
    yield* Effect.sleep(40);
    events.push("slot:end");
    return `detail:${params.id}`;
  }
}

@Page(UserPage, { path: "/users/:id?", slots: [UserDetailSlot] })
class UsersPage implements PageModule<string> {
  *load(input: PageInput) {
    events.push("page:start");
    yield* Effect.sleep(40);
    events.push("page:end");
    return `user:${input.params.id ?? "all"}`;
  }
}

/** Its component throws when it is rendered: only a request that renders the page notices. */
@Page(Boom, "/boom")
class BoomPage {}

@Module()
@UseUi({ path: "/", routes: [RootLayout, UsersPage, BoomPage] })
class AppModule {}

const payloadOf = (body: string) =>
  JSON.parse(/<script id="__efkit_ui__"[^>]*>(.*?)<\/script>/s.exec(body)![1]!);

describe("what a request loads", () => {
  it("gives a layout its own path and the request, and no page's params", async () => {
    events.length = 0;
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      await app.get("/users/7");
      expect(seen.layout?.path).toBe("/");
      expect(seen.layout).not.toHaveProperty("params");
      expect(seen.layout?.parents).toEqual([]);
      expect(seen.layout?.request).toBeInstanceOf(Request);
    } finally {
      await app.close();
    }
  });

  it("loads the page and its slots together, not one after another", async () => {
    events.length = 0;
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      await app.get("/users/7");
      // Both started before either finished.
      expect(events.indexOf("page:start")).toBeLessThan(events.indexOf("slot:end"));
      expect(events.indexOf("slot:start")).toBeLessThan(events.indexOf("page:end"));
    } finally {
      await app.close();
    }
  });

  it("does not load or render a slot that is not active, and says so to the browser", async () => {
    events.length = 0;
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      const off = await app.get("/users");
      expect(events).not.toContain("slot:start");
      expect(off.body).not.toContain('class="modal"');
      const payload = payloadOf(off.body);
      expect(payload.inactive).toEqual([[], ["UserDetailSlot"]]);
      expect(payload.slots).toEqual({});
      events.length = 0;
      const on = await app.get("/users/7");
      expect(events).toContain("slot:end");
      expect(on.body).toContain('class="modal"');
      expect(on.body).toContain("detail:7");
      expect(payloadOf(on.body).inactive).toBeUndefined();
    } finally {
      await app.close();
    }
  });

  it("sends the payload alone, without rendering, to a browser that renders the page itself", async () => {
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      const payload = await app.get("/boom", { "x-efkit-navigation": "payload" });
      expect(payload.status).toBe(200);
      expect(payload.headers.get("content-type")).toContain("application/json");
      expect(payload.headers.get("vary")).toContain("x-efkit-navigation");
      expect(JSON.parse(payload.body)).toMatchObject({ path: "/boom", params: {} });
      // The same page rendered for a request that asks for the document fails in its component.
      expect((await app.get("/boom")).status).toBe(500);
    } finally {
      await app.close();
    }
  });

  it("varies the document by the same header, and answers a miss as it always did", async () => {
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      const page = await app.get("/users/7");
      expect(page.headers.get("content-type")).toContain("text/html");
      expect(page.headers.get("vary")).toContain("x-efkit-navigation");
      const miss = await app.get("/nowhere", { "x-efkit-navigation": "payload" });
      expect(miss.status).toBe(404);
    } finally {
      await app.close();
    }
  });
});
