import type { LayoutModule, PageInput, PageModule } from "@efkit/ui-platform";
import { Module } from "@efkit/core";
import {
  Layout,
  Page,
  Slot,
  UseUi,
  levelKey,
  reuseHeader,
  writeReuseKeys,
} from "@efkit/ui-platform";
import { RippleUiPlatform } from "@efkit/ui-platform-ripple";
import { describe, expect, it } from "vitest";
import { Dialog, DialogShell, Detail, ListHost } from "../fixtures/nested.tsrx";
import { serve } from "./serve";

const loads: string[] = [];
const inputs: Record<string, PageInput> = {};

@Page(ListHost, { path: "/list", slots: ["detail"] })
class ListPage implements PageModule<string> {
  *load(input: PageInput) {
    loads.push("list");
    inputs.list = input;
    return "rows";
  }
}

@Page(Detail, { path: "/list/:id", asSlot: "detail" })
class DetailPage implements PageModule<string> {
  *load(input: PageInput) {
    loads.push(`detail:${input.params.id}`);
    return `detail ${input.params.id}`;
  }
}

@Module()
@UseUi({ path: "/", routes: [ListPage, DetailPage] })
class AppModule {}

const payloadOnly = { "x-efkit-navigation": "payload" };
const listKey = levelKey("/list", {}, "");
const holdsList = { ...payloadOnly, [reuseHeader]: writeReuseKeys([listKey]) };

describe("a slot page, on the server", () => {
  it("loads the host with its own params and the slot page with its own", async () => {
    loads.length = 0;
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      const response = await app.get("/list/2", payloadOnly);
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
      const response = await app.get("/list", payloadOnly);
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
      const response = await app.get("/list/2", holdsList);
      const payload = JSON.parse(response.body);
      expect(loads).toEqual(["detail:2"]);
      expect(payload.reused).toEqual([listKey]);
      expect(payload.background).not.toHaveProperty("data");
      expect(response.headers.get("vary")).toContain(reuseHeader);
    } finally {
      await app.close();
    }
  });

  it("loads the host again when the query changed, and for a request that is not the browser's own", async () => {
    loads.length = 0;
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      await app.get("/list/2?tab=b", holdsList);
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
      const response = await app.get("/list", holdsList);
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

describe("a page whose load reads the request", () => {
  it("is reported as volatile, and the one that does not is not", async () => {
    @Page(ListHost, { path: "/list", slots: ["detail"] })
    class Reading implements PageModule<string> {
      *load({ request }: PageInput) {
        return new URL(request.url).pathname;
      }
    }
    @Page(Detail, { path: "/list/:id", asSlot: "detail" })
    class Slot implements PageModule<string> {
      *load() {
        return "d";
      }
    }
    @Module()
    @UseUi({ path: "/", routes: [Reading, Slot] })
    class App {}
    const app = serve(App, RippleUiPlatform.layer());
    try {
      const first = JSON.parse((await app.get("/list/1", payloadOnly)).body);
      expect(first.volatile).toEqual([listKey]);
      expect(first.background.data).toBe("/list/1");
      expect(JSON.parse((await app.get("/list/2", payloadOnly)).body).volatile).toEqual([listKey]);
    } finally {
      await app.close();
    }
  });
});

describe("a slot page owned by a layout", () => {
  @Layout(DialogShell, { path: "/", slots: ["dialog"] })
  class ShellLayout implements LayoutModule {}

  @Page(Dialog, { path: "/login", asSlot: "dialog" })
  class LoginPage implements PageModule<string> {
    *load() {
      return "sign in";
    }
  }

  @Page(ListHost, "/board")
  class BoardPage implements PageModule<string> {
    *load() {
      return "board rows";
    }
  }

  @Page(Dialog, { path: "/board/share", asSlot: "dialog" })
  class SharePage implements PageModule<string> {
    *load() {
      return "share it";
    }
  }

  @Module()
  @UseUi({ path: "/", routes: [ShellLayout, LoginPage, BoardPage, SharePage] })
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
      const payload = JSON.parse((await app.get("/board/share", payloadOnly)).body);
      expect(payload.background).toMatchObject({ path: "/board", data: "board rows" });
    } finally {
      await app.close();
    }
  });
});

describe("the slots a plan accepts", () => {
  const start = (...routes: unknown[]) => {
    @Module()
    @UseUi({ path: "/", routes: routes as never })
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
    @UseUi({ path: "/", routes: [Outer, ListPage, DetailPage] })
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
