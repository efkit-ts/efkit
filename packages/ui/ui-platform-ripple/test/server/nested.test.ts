import type { EventContext } from "@efkit/events";
import type { LayoutHandler, PageHandler, PageInput } from "@efkit/ui-platform";
import { Module } from "@efkit/core";
import {
  Layout,
  Page,
  Slot,
  UseUi,
  behindHeader,
  levelKey,
  reuseHeader,
  payloadUrl,
  writeHave,
} from "@efkit/ui-platform";
import { RippleUiPlatform } from "@efkit/ui-platform-ripple";
import { describe, expect, it } from "vitest";
import { Dialog, DialogShell, Detail, ListHost } from "../fixtures/nested.tsrx";
import { serve } from "./serve";

const loads: string[] = [];
const inputs: Record<string, PageInput> = {};

@Page(ListHost, { path: "/list", slots: ["detail"] })
class ListPage implements PageHandler<string> {
  *handle({ input }: EventContext<PageInput>) {
    loads.push("list");
    inputs.list = input;
    return "rows";
  }
}

@Page(Detail, { path: "/list/:id", asSlot: "detail" })
class DetailPage implements PageHandler<string> {
  *handle({ input }: EventContext<PageInput>) {
    loads.push(`detail:${input.params.id}`);
    return `detail ${input.params.id}`;
  }
}

@Module()
@UseUi("/", { routes: [ListPage, DetailPage] })
class AppModule {}

const listKey = levelKey("/list", {}, "");
const holdsList = { [reuseHeader]: writeHave({ skip: [listKey], etags: [] }) };

describe("a slot page, on the server", () => {
  it("loads the host with its own params and the slot page with its own", async () => {
    loads.length = 0;
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      const response = await app.get(payloadUrl("/list/2"));
      expect(JSON.parse(response.body)).toMatchObject({
        path: "/list/:id",
        params: { id: "2" },
        data: "detail 2",
        background: { path: "/list", params: {}, data: "rows" },
      });
      expect(loads.sort()).toEqual(["detail:2", "list"]);
      expect(inputs.list?.path).toBe("/list");
      expect(inputs.list?.params).toEqual({});
    } finally {
      await app.close();
    }
  });

  it("does not load the slot page when the route is the host's", async () => {
    loads.length = 0;
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      const response = await app.get(payloadUrl("/list"));
      expect(loads).toEqual(["list"]);
      expect(JSON.parse(response.body)).not.toHaveProperty("background");
    } finally {
      await app.close();
    }
  });

  it("does not load a host the browser says it holds, and says which it reused", async () => {
    loads.length = 0;
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      const response = await app.get(payloadUrl("/list/2"), holdsList);
      const payload = JSON.parse(response.body);
      expect(loads).toEqual(["detail:2"]);
      expect(payload.reused).toEqual([listKey]);
      expect(payload.background).not.toHaveProperty("data");
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    } finally {
      await app.close();
    }
  });

  it("loads the host again when the query changed, and for a request that is not the browser's own", async () => {
    loads.length = 0;
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      await app.get(payloadUrl("/list/2", "?tab=b"), holdsList);
      expect(loads.sort()).toEqual(["detail:2", "list"]);
      loads.length = 0;
      await app.get("/list/2", { [reuseHeader]: holdsList[reuseHeader] });
      expect(loads.sort()).toEqual(["detail:2", "list"]);
    } finally {
      await app.close();
    }
  });

  it("reuses the host the browser held when the route becomes the host's own", async () => {
    loads.length = 0;
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      const response = await app.get(payloadUrl("/list"), holdsList);
      expect(loads).toEqual([]);
      expect(JSON.parse(response.body).reused).toEqual([listKey]);
    } finally {
      await app.close();
    }
  });

  it("renders the slot page inside its host, and not on the host's own route", async () => {
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      const page = (await app.get("/list/2")).body;
      expect(page).toMatch(/class="host"[\s\S]*class="modal"[\s\S]*class="detail"/);
      expect(page).toContain("detail 2");
      expect((await app.get("/list")).body).not.toContain('class="modal"');
    } finally {
      await app.close();
    }
  });
});

describe("a page whose handle reads the request", () => {
  it("is reported as volatile, and the one that does not is not", async () => {
    @Page(ListHost, { path: "/list", slots: ["detail"] })
    class Reading implements PageHandler<string> {
      *handle({ input: { request } }: EventContext<PageInput>) {
        return new URL(request.url).pathname;
      }
    }
    @Page(Detail, { path: "/list/:id", asSlot: "detail" })
    class Slot implements PageHandler<string> {
      *handle() {
        return "d";
      }
    }
    @Module()
    @UseUi("/", { routes: [Reading, Slot] })
    class App {}
    const app = serve(App, RippleUiPlatform.layer());
    try {
      const first = JSON.parse((await app.get(payloadUrl("/list/1"))).body);
      expect(first.volatile).toEqual([listKey]);
      expect(first.background.data).toBe("/list/1");
      expect(JSON.parse((await app.get(payloadUrl("/list/2"))).body).volatile).toEqual([listKey]);
    } finally {
      await app.close();
    }
  });
});

describe("a slot page owned by a layout", () => {
  @Layout(DialogShell, { path: "/", slots: ["dialog"] })
  class ShellLayout implements LayoutHandler {}

  @Page(Dialog, { path: "/login", asSlot: "dialog" })
  class LoginPage implements PageHandler<string> {
    *handle() {
      return "sign in";
    }
  }

  @Page(ListHost, "/board")
  class BoardPage implements PageHandler<string> {
    *handle() {
      return "board rows";
    }
  }

  @Page(Dialog, { path: "/board/share", asSlot: "dialog" })
  class SharePage implements PageHandler<string> {
    *handle() {
      return "share it";
    }
  }

  @Module()
  @UseUi("/", { routes: [ShellLayout, LoginPage, BoardPage, SharePage] })
  class DialogApp {}

  it("renders in the layout's slot, with nothing as the layout's children, when no page is behind it", async () => {
    const app = serve(DialogApp, RippleUiPlatform.layer());
    try {
      const page = (await app.get("/login")).body;
      expect(page).toMatch(/class="dialog-shell"[\s\S]*class="dialog"[\s\S]*sign in/);
      expect(page).toContain('<main class="main"><!--[--><!--]--></main>');
    } finally {
      await app.close();
    }
  });

  it("keeps the page behind it on screen, when there is one", async () => {
    const app = serve(DialogApp, RippleUiPlatform.layer());
    try {
      const page = (await app.get("/board/share")).body;
      expect(page).toMatch(/class="main"[\s\S]*class="host"[\s\S]*board rows/);
      expect(page).toMatch(/class="dialog"[\s\S]*share it/);
      const payload = JSON.parse((await app.get(payloadUrl("/board/share"))).body);
      expect(payload.background).toMatchObject({ path: "/board", data: "board rows" });
    } finally {
      await app.close();
    }
  });
});

describe("a slot page declared behind: shown", () => {
  const shownLoads: string[] = [];

  @Layout(DialogShell, { path: "/", slots: ["dialog"] })
  class ShellLayout implements LayoutHandler {}

  @Page(ListHost, "/account/:tab")
  class AccountPage implements PageHandler<string> {
    *handle({ input }: EventContext<PageInput>) {
      shownLoads.push(`account:${input.params.tab}`);
      return `account ${input.params.tab}`;
    }
  }

  @Page(Dialog, { path: "/policies/:doc", asSlot: "dialog", behind: "shown" })
  class PolicyPage implements PageHandler<string> {
    *handle({ input }: EventContext<PageInput>) {
      shownLoads.push(`policy:${input.params.doc}`);
      return `policy ${input.params.doc}`;
    }
  }

  @Module()
  @UseUi("/", { routes: [ShellLayout, AccountPage, PolicyPage] })
  class ShownApp {}

  const accountKey = levelKey("/account/:tab", { tab: "billing" }, "?x=1");

  it("renders over the page the browser names, loading it with its own params", async () => {
    shownLoads.length = 0;
    const app = serve(ShownApp, RippleUiPlatform.layer());
    try {
      const response = await app.get(payloadUrl("/policies/terms"), {
        [behindHeader]: "/account/billing?x=1",
      });
      expect(JSON.parse(response.body)).toMatchObject({
        path: "/policies/:doc",
        params: { doc: "terms" },
        data: "policy terms",
        background: {
          path: "/account/:tab",
          params: { tab: "billing" },
          address: "/account/billing?x=1",
          data: "account billing",
        },
      });
      expect(shownLoads.sort()).toEqual(["account:billing", "policy:terms"]);
    } finally {
      await app.close();
    }
  });

  it("reuses the page behind that the browser holds", async () => {
    shownLoads.length = 0;
    const app = serve(ShownApp, RippleUiPlatform.layer());
    try {
      const response = await app.get(payloadUrl("/policies/terms"), {
        [behindHeader]: "/account/billing?x=1",
        [reuseHeader]: writeHave({ skip: [accountKey], etags: [] }),
      });
      const payload = JSON.parse(response.body);
      expect(shownLoads).toEqual(["policy:terms"]);
      expect(payload.reused).toEqual([accountKey]);
      expect(payload.background).not.toHaveProperty("data");
    } finally {
      await app.close();
    }
  });

  it("renders over its prefix without the header, or when the header names no regular page", async () => {
    const app = serve(ShownApp, RippleUiPlatform.layer());
    try {
      for (const headers of [
        {},
        { [behindHeader]: "/policies/privacy" },
        { [behindHeader]: "/nowhere" },
        { [behindHeader]: "http://elsewhere.test/account/billing" },
      ]) {
        const payload = JSON.parse((await app.get(payloadUrl("/policies/terms"), headers)).body);
        expect(payload).not.toHaveProperty("background");
        expect(payload.data).toBe("policy terms");
      }
      expect((await app.get("/policies/terms")).body).toMatch(/class="dialog"[\s\S]*policy terms/);
    } finally {
      await app.close();
    }
  });
});

describe("the slots a plan accepts", () => {
  const start = (...routes: unknown[]) => {
    @Module()
    @UseUi("/", { routes: routes as never })
    class App {}
    return serve(App, RippleUiPlatform.layer()).get("/");
  };

  it("needs an owner that lists the name, behind a regular page under the same layouts", async () => {
    @Page(Dialog, { path: "/orphan", asSlot: "dialog" })
    class Orphan {}
    await expect(start(Orphan)).rejects.toThrow(/no page or layout above \/orphan lists it/);

    @Page(ListHost, { path: "/a", slots: ["x"] })
    class Root {}
    @Page(Dialog, { path: "/a/b", asSlot: "x" })
    class First {}
    @Page(Dialog, { path: "/a/b/c", asSlot: "x" })
    class Second {}
    await expect(start(Root, First, Second)).rejects.toThrow(/slot pages do not nest/);

    @Page(ListHost, { path: "/opt/:id?", slots: ["more"] })
    class Optional {}
    @Page(Dialog, { path: "/opt/:id?/more", asSlot: "more" })
    class More {}
    await expect(start(Optional, More)).rejects.toThrow(/optional param/);

    @Layout(DialogShell, { path: "/list", exact: true })
    class ExactLayout {}
    await expect(start(ExactLayout, ListPage, DetailPage)).rejects.toThrow(
      /must sit under the same layouts/,
    );
  });

  it("lets the nearest owner render a slot page that an outer layout lists too", async () => {
    @Layout(DialogShell, { path: "/", slots: ["detail"] })
    class Outer {}
    @Module()
    @UseUi("/", { routes: [Outer, ListPage, DetailPage] })
    class Shadowed {}
    const app = serve(Shadowed, RippleUiPlatform.layer());
    try {
      const page = (await app.get("/list/2")).body;
      expect(page.match(/class="modal"/g)).toHaveLength(1);
      expect(page).toMatch(/class="host"[\s\S]*class="modal"[\s\S]*detail 2/);
    } finally {
      await app.close();
    }
  });

  it("needs every listed name provided, and a name that is a @Slot not to be a slot page", async () => {
    @Page(ListHost, { path: "/lonely", slots: ["nothing"] })
    class Lonely {}
    await expect(start(Lonely)).rejects.toThrow(/lists the slot "nothing", which nothing provides/);

    @Slot(Dialog, "detail")
    class DetailSlot {}
    await expect(start(ListPage, DetailPage, DetailSlot)).rejects.toThrow(/which is also a @Slot/);

    @Slot(Dialog, "twin")
    class Twin {}
    @Slot(Dialog, "twin")
    class Other {}
    await expect(start(Twin, Other)).rejects.toThrow(/are both the slot "twin"/);
  });
});
