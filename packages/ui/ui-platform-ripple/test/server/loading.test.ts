import type { EventContext } from "@efkit/events";
import type {
  LayoutHandler,
  LayoutInput,
  PageHandler,
  PageInput,
  SlotHandler,
  SlotInput,
} from "@efkit/ui-platform";
import { Module } from "@efkit/core";
import {
  Layout,
  Page,
  Slot,
  UseUi,
  cancel,
  hashOf,
  levelKey,
  payloadUrl,
  reuseHeader,
  writeHave,
} from "@efkit/ui-platform";
import { RippleUiPlatform } from "@efkit/ui-platform-ripple";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { AppLayout, UserDetail, UserPage } from "../fixtures/app.tsrx";
import { Boom } from "../fixtures/request.tsrx";
import { serve } from "./serve";

const events: string[] = [];
const seen: { layout?: LayoutInput } = {};

@Layout(AppLayout, "/")
class RootLayout implements LayoutHandler<string> {
  *handle({ input }: EventContext<LayoutInput>) {
    events.push("layout");
    seen.layout = input;
    return "layout";
  }
}

@Slot(UserDetail, "UserDetailSlot")
class UserDetailSlot implements SlotHandler<string> {
  *handle({ input: { params } }: EventContext<SlotInput>) {
    events.push("slot:start");
    yield* Effect.sleep(40);
    events.push("slot:end");
    return `detail:${params.id}`;
  }
}

@Page(UserPage, { path: "/users/:id?", slots: ["UserDetailSlot"] })
class UsersPage implements PageHandler<string> {
  *handle({ input }: EventContext<PageInput>) {
    events.push("page:start");
    yield* Effect.sleep(40);
    events.push("page:end");
    return `user:${input.params.id ?? "all"}`;
  }
}

/** Its component throws when it is rendered: only a request that renders the page notices. */
@Page(Boom, "/boom")
class BoomPage {}

/** Stops its render from its handle(): nothing is written, and nothing changes in the browser. */
@Page(Boom, "/cancel")
class CancelPage {
  *handle() {
    return cancel();
  }
}

@Module()
@UseUi("/", { routes: [RootLayout, UsersPage, UserDetailSlot, BoomPage, CancelPage] })
class AppModule {}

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

  it("sends the payload alone, without rendering, to a browser that renders the page itself", async () => {
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      const payload = await app.get(payloadUrl("/boom"));
      expect(payload.status).toBe(200);
      expect(payload.headers.get("content-type")).toContain("application/json");
      expect(payload.headers.get("cache-control")).toBe("private, no-store");
      expect(JSON.parse(payload.body)).toMatchObject({ path: "/boom", params: {} });
      // The same page rendered for a request that asks for the document fails in its component.
      expect((await app.get("/boom")).status).toBe(500);
    } finally {
      await app.close();
    }
  });

  it("keeps no cache, and answers a miss of the payload endpoint as one", async () => {
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      const page = await app.get("/users/7");
      expect(page.headers.get("content-type")).toContain("text/html");
      expect(page.headers.get("cache-control")).toBe("private, no-store");
      expect(page.headers.has("vary")).toBe(false);
      const miss = await app.get(payloadUrl("/nowhere"));
      expect(miss.status).toBe(404);
    } finally {
      await app.close();
    }
  });

  it("answers 204 when a load cancels the render, for the document and for the payload", async () => {
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      for (const address of ["/cancel", payloadUrl("/cancel")]) {
        const response = await app.get(address);
        expect(response.status).toBe(204);
        expect(response.body).toBe("");
      }
    } finally {
      await app.close();
    }
  });

  it("names a payload's plan, and reads an optional param that is absent as absent", async () => {
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      const payload = JSON.parse((await app.get(payloadUrl("/users"))).body);
      expect(payload.plan).toEqual(expect.any(String));
      expect(payload.params).toEqual({});
      expect(JSON.parse((await app.get(payloadUrl("/users/7"))).body).params).toEqual({ id: "7" });
    } finally {
      await app.close();
    }
  });

  it("leaves out what the browser holds under the same validator, and keeps what differs", async () => {
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      const key = levelKey("/users/:id?", { id: "7" }, "");
      const have = (page: unknown, layout: unknown) => ({
        [reuseHeader]: writeHave({
          skip: [],
          etags: [
            [key, hashOf([page, { UserDetailSlot: "detail:7" }])],
            ["layout:/", hashOf([layout, {}])],
          ],
        }),
      });
      const same = JSON.parse(
        (await app.get(payloadUrl("/users/7"), have("user:7", "layout"))).body,
      );
      // The loads ran; what the browser holds is not sent again.
      expect(same.reused).toEqual([key]);
      expect(same.sameLayouts).toEqual(["/"]);
      expect(same).not.toHaveProperty("data");
      expect(same.parents).toEqual([null]);
      expect(same.slots).toEqual({});
      const changed = JSON.parse(
        (await app.get(payloadUrl("/users/7"), have("user:OLD", "OLD"))).body,
      );
      expect(changed.data).toBe("user:7");
      expect(changed.parents).toEqual(["layout"]);
      expect(changed.reused).toBeUndefined();
      expect(changed.sameLayouts).toBeUndefined();
    } finally {
      await app.close();
    }
  });
});
