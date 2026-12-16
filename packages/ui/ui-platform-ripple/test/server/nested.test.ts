import type { LayoutModule, PageInput, PageModule } from "@efkit/ui-platform";
import { Module } from "@efkit/core";
import { Layout, Page, UseUi, levelKey, reuseHeader, writeReuseKeys } from "@efkit/ui-platform";
import { RippleUiPlatform } from "@efkit/ui-platform-ripple";
import { describe, expect, it } from "vitest";
import { Dialog, DialogShell, Detail, ListHost } from "../fixtures/nested.tsrx";
import { serve } from "./serve";

const loads: string[] = [];
const inputs: Record<string, PageInput> = {};

@Page(ListHost, "/list")
class ListPage implements PageModule<string> {
  *load(input: PageInput) {
    loads.push("list");
    inputs.list = input;
    return "rows";
  }
}

@Page(Detail, { path: "/list/:id", slot: "detail" })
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
        host: { path: "/list", params: {}, data: "rows" },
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
      expect(JSON.parse(response.body)).not.toHaveProperty("host");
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
      expect(payload.host).not.toHaveProperty("data");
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
    @Page(ListHost, "/list")
    class Reading implements PageModule<string> {
      *load({ request }: PageInput) {
        return new URL(request.url).pathname;
      }
    }
    @Page(Detail, { path: "/list/:id", slot: "detail" })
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
      expect(first.host.data).toBe("/list/1");
      expect(JSON.parse((await app.get("/list/2", payloadOnly)).body).volatile).toEqual([listKey]);
    } finally {
      await app.close();
    }
  });
});

describe("a slot page hosted by a layout", () => {
  @Layout(DialogShell, "/")
  class ShellLayout implements LayoutModule {}

  @Page(Dialog, { path: "/login", slot: "dialog" })
  class LoginPage implements PageModule<string> {
    *load() {
      return "sign in";
    }
  }

  @Module()
  @UseUi({ path: "/", routes: [ShellLayout, LoginPage] })
  class LoginApp {}

  it("renders in the layout's slot, with nothing as the layout's children", async () => {
    const app = serve(LoginApp, RippleUiPlatform.layer());
    try {
      const page = (await app.get("/login")).body;
      expect(page).toMatch(/class="dialog-shell"[\s\S]*class="dialog"[\s\S]*sign in/);
      expect(page).toContain('<main class="main"><!--[--><!--]--></main>');
    } finally {
      await app.close();
    }
  });
});

describe("the slot pages a plan accepts", () => {
  const start = (...routes: unknown[]) => {
    @Module()
    @UseUi({ path: "/", routes: routes as never })
    class App {}
    return serve(App, RippleUiPlatform.layer()).get("/");
  };

  it("needs a host, a regular host, a plain route and the same layouts", async () => {
    @Page(Dialog, { path: "/orphan", slot: "dialog" })
    class Orphan {}
    await expect(start(Orphan)).rejects.toThrow(/no page or layout is a prefix/);

    @Page(ListHost, "/a")
    class Root {}
    @Page(Dialog, { path: "/a/b", slot: "one" })
    class First {}
    @Page(Dialog, { path: "/a/b/c", slot: "two" })
    class Second {}
    await expect(start(Root, First, Second)).rejects.toThrow(/slot pages do not nest/);

    @Page(ListHost, "/opt/:id?")
    class Optional {}
    @Page(Dialog, { path: "/opt/:id?/more", slot: "more" })
    class More {}
    await expect(start(Optional, More)).rejects.toThrow(/optional param/);

    @Page(Dialog, { path: "/list/x", slot: "" })
    class Unnamed {}
    await expect(start(ListPage, Unnamed)).rejects.toThrow(/non-empty name/);

    @Layout(DialogShell, { path: "/list", exact: true })
    class ExactLayout {}
    await expect(start(ExactLayout, ListPage, DetailPage)).rejects.toThrow(
      /must sit under the same layouts/,
    );
  });
});
