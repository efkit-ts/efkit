import type { ModuleClass } from "@efkit/core/contracts";
import type { EventContext } from "@efkit/events";
import type {
  LayoutHandler,
  LayoutProps,
  ErrorPageProps,
  PageProps,
  PageRouteProps,
  SlotProps,
  UiComponent,
  Environment,
  PageInput,
  PageHandler,
  UiPlatformContract,
  SlotHandler,
  UiView,
} from "@efkit/ui-platform";
import type { Scope } from "effect";
import { createApplication } from "@efkit/app";
import { Module, UseLayer, UseModule } from "@efkit/core";
import {
  ErrorPage,
  Layout,
  Page,
  registerServerFunctions,
  Slot,
  UiPlatform,
  UseUi,
} from "@efkit/ui-platform";
import { Cause, Context, Deferred, Effect, Exit, Fiber, Schema } from "effect";
import { HttpEffect, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import { Route } from "effect/ui";
import { describe, expect, it } from "vitest";

class Greeting extends Context.Service<Greeting, { readonly hello: (name: string) => string }>()(
  "test/Greeting",
) {}

class Title extends Context.Service<Title, string>()("test/Title") {}
class SectionTitle extends Context.Service<SectionTitle, string>()("test/SectionTitle") {}
class HomeTitle extends Context.Service<HomeTitle, string>()("test/HomeTitle") {}

const record: string[] = [];

/** Renders a component to a string with what a renderer gives it: the props, and its children. */
async function render(component: UiComponent, props: Record<string, unknown>, children?: unknown) {
  return String(await component({ ...props, ...(children ? { children } : {}) } as never));
}

/** Awaits each level outside in: the layouts, the page, and each slot the markup asks for. */
const stubRenderer: UiPlatformContract = {
  async render(view: UiView) {
    type Slots = Record<string, { component: UiComponent; props: unknown }>;
    // A slot as the stub renders it: its component with its props, under its name.
    const rendered = async (slots: Slots) =>
      Object.fromEntries(
        await Promise.all(
          Object.entries(slots).map(async ([name, entry]) => [
            name,
            `slot:${name}:${await render(entry.component, entry.props as never)}`,
          ]),
        ),
      );
    const matched = view.page!;
    const { slots, ...page } = matched.props;
    let body = await render(matched.component, {
      ...page,
      environment: matched.environment,
      slots: await rendered(slots as Slots),
    });
    for (const layout of view.layouts.toReversed()) {
      const { slots, children: _children, ...props } = layout.props;
      body = await render(layout.component, {
        ...props,
        environment: layout.environment,
        children: body,
        slots: await rendered(slots as Slots),
      });
    }
    return { head: "", body };
  },
};

type ShellProps = LayoutProps<string, never, []> & { readonly environment: Environment };

/** A layout's component reads its own module's services through its environment. */
async function RootLayoutComponent(props: ShellProps) {
  const title = await props.environment.run(function* () {
    return yield* Title;
  });
  return `<layout title="${title}" data="${props.data}">${String(props.children)}</layout>`;
}

async function SectionLayoutComponent(props: ShellProps) {
  const title = await props.environment.run(function* () {
    return yield* SectionTitle;
  });
  return `<layout title="${title}" data="${props.data}">${String(props.children)}</layout>`;
}

async function HomeLayoutComponent(props: ShellProps) {
  const title = await props.environment.run(function* () {
    return yield* HomeTitle;
  });
  return `<home title="${title}">${String(props.children)}</home>`;
}

/** A slot as the stub renders it: its component with its props, under its name. */
const text = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value));

/** A page's component: its props as the platform types them, and its slots under their names. */
function PageComponent(
  props: PageProps<string, "counter", [string | undefined, string | undefined]>,
) {
  const counter = props.slots.counter;
  return `<page params=${JSON.stringify(props.params)} data=${JSON.stringify(props.data)} parents=${JSON.stringify(props.parents)} query=${JSON.stringify(props.context.query)}>${counter === undefined ? "" : text(counter)}</page>`;
}

function SlotComponent(props: SlotProps<number>) {
  return `<counter params=${JSON.stringify(props.params)}>${props.data}</counter>`;
}

@Layout(RootLayoutComponent, "/")
class RootLayoutHandler implements LayoutHandler<string> {
  *handle() {
    record.push("root");
    return "root:data";
  }
}

@Page(PageComponent, "/")
class HomePage {}

/** Each module provides what the components and handlers it mounts read. */
@Module()
@UseLayer(Title, "Efkit")
@UseUi("/", { routes: [RootLayoutHandler, HomePage] })
class RootModule {}

/** A shell for the home page alone: `exact` keeps it off the pages under `/`. */
@Layout(HomeLayoutComponent, { path: "/", exact: true })
class HomeLayoutHandler {}

@Module()
@UseLayer(HomeTitle, "Home")
@UseUi("/", { routes: [HomeLayoutHandler] })
class HomeShellModule {}

@Layout(SectionLayoutComponent, "/")
class UsersLayoutHandler implements LayoutHandler<string> {
  *handle() {
    record.push("users");
    return "users:data";
  }
}

@Slot(SlotComponent, "counter")
class CounterSlotHandler implements SlotHandler<number> {
  *handle() {
    record.push("counter");
    return 7;
  }
}

/** The list, with the detail as a slot: `/users` shows the list, `/users/:id` the list with it. */
@Page(PageComponent, { path: "/:id?", slots: ["counter"] })
class UsersPage implements PageHandler<string> {
  *handle({ input }: EventContext<PageInput>) {
    record.push("page");
    const greeting = yield* Greeting;
    return `users:${greeting.hello(input.params.id ?? "all")}`;
  }
}

@Module()
@UseLayer(SectionTitle, "Users")
@UseLayer({ token: Greeting, use: { hello: (name: string) => `Hello ${name}` } })
@UseUi("/users", { routes: [UsersLayoutHandler, UsersPage, CounterSlotHandler] })
class UsersModule {}

/** Reads a service its module cannot see. */
@Page(PageComponent, "/")
class HiddenPage implements PageHandler<string> {
  *handle() {
    yield* Title;
    return "hidden";
  }
}

@Module()
@UseUi("/hidden", { routes: [HiddenPage] })
class HiddenModule {}

@Page(PageComponent, "/")
class FailPage implements PageHandler<string> {
  *handle(): Generator<unknown, string, unknown> {
    throw new Error("load failed");
  }
}

@Module()
@UseUi("/fail", { routes: [FailPage] })
class FailModule {}

@Module({ visibility: "global" })
@UseLayer(UiPlatform, stubRenderer)
class StubRendererModule {}

@Module()
@UseModule(StubRendererModule)
@UseModule(RootModule)
@UseModule(HomeShellModule)
@UseModule(UsersModule)
@UseModule(HiddenModule)
@UseModule(FailModule)
class AppModule {}

@Module()
@UseUi("/", { routes: [HomePage] })
class NoRenderer {}

/** An error a domain raises, with a page of its own. */
class TeapotError extends Error {}

const errorPage = (name: string) => (props: ErrorPageProps) =>
  `<${name} status="${props.status}" path="${props.context.url}"/>`;

@Page(PageComponent, "/teapot")
class TeapotPage implements PageHandler<string> {
  *handle(): Generator<unknown, string, unknown> {
    throw new TeapotError("short and stout");
  }
}

/** A layout that cannot load for a request must not hide the error page. */
@Layout((props: ShellProps) => `<broken>${String(props.children)}</broken>`, "/broken")
class BrokenLayoutHandler implements LayoutHandler<string> {
  *handle(): Generator<unknown, string, unknown> {
    throw new Error("layout failed");
  }
}

@Module()
@UseUi("/", { routes: [BrokenLayoutHandler, TeapotPage] })
class BrokenModule {}

/** The root only composes: its error pages answer for every module's failures. */
@Module()
@UseModule(StubRendererModule)
@UseModule(RootModule)
@UseModule(UsersModule)
@UseModule(FailModule)
@UseModule(BrokenModule)
@ErrorPage(errorPage("unexpected"))
@ErrorPage(errorPage("teapot"), TeapotError, { status: 418 })
@ErrorPage(errorPage("server-error"), "5xx")
@ErrorPage(errorPage("not-found"), 404)
class ErrorsApp {}

const html = { accept: "text/html,application/xhtml+xml" };

type HttpApp = Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  unknown,
  HttpServerRequest.HttpServerRequest | Scope.Scope
>;

/** Runs the application until `done` settles; an application failure fails the test. */
const runUntil = Effect.fnUntraced(function* (
  application: Effect.Effect<void, unknown>,
  done: Effect.Effect<Answer, unknown>,
) {
  const fiber = yield* Effect.forkScoped(application);
  const stopped = Effect.flatMap(Fiber.await(fiber), (exit) =>
    Exit.isSuccess(exit)
      ? Effect.die("The application stopped early")
      : Effect.failCause(exit.cause),
  );
  const result = yield* Effect.exit(Effect.raceFirst(done, stopped));
  yield* Fiber.interrupt(fiber);
  const exit = yield* Fiber.await(fiber);
  if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
    return yield* Effect.failCause(exit.cause);
  }
  return yield* result;
}, Effect.scoped);

type Answer = { status: number; body: string; headers: Record<string, string> };

/** Serves one application in process, sends one request, and returns the status, body and headers. */
function get(
  root: ModuleClass,
  path: string,
  headers: Record<string, string> = {},
): Promise<Answer> {
  const served = Deferred.makeUnsafe<HttpApp, unknown>();
  const server = HttpServer.make({
    address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3000),
    serve: (app) => Deferred.succeed(served, app),
  });
  const request = HttpServerRequest.fromWeb(new Request(`http://localhost${path}`, { headers }));
  const send = Effect.flatMap(Deferred.await(served), (app) =>
    Effect.scoped(
      Effect.gen(function* () {
        const response = yield* Deferred.make<HttpServerResponse.HttpServerResponse>();
        // `toHandled` answers a failed request with 500 and a miss with 404, as the server does.
        yield* Effect.exit(
          HttpEffect.toHandled(app, (_, result) => Deferred.succeed(response, result)).pipe(
            Effect.provideService(HttpServerRequest.HttpServerRequest, request),
          ),
        );
        const result = yield* Deferred.await(response);
        const web = HttpServerResponse.toWeb(result);
        return {
          status: web.status,
          body: yield* Effect.promise(() => web.text()),
          headers: Object.fromEntries(web.headers),
        };
      }),
    ),
  );
  return Effect.runPromise(
    runUntil(
      createApplication(root).pipe(
        Effect.provideService(HttpServer.HttpServer, server),
        Effect.onExit((exit) =>
          Exit.isFailure(exit) ? Deferred.failCause(served, exit.cause) : Effect.void,
        ),
      ),
      send,
    ),
  );
}

describe("UI routes", () => {
  it("renders a page inside the layouts its route sits under, each handle() in its module", async () => {
    record.length = 0;
    const response = await get(AppModule, "/users/42?x=1");
    expect(response.status).toBe(200);
    expect(response.body).toContain(
      '<layout title="Efkit" data="root:data"><layout title="Users" data="users:data">' +
        '<page params={"id":"42"} data="users:Hello 42" parents=["root:data","users:data"] query={"x":"1"}>' +
        'slot:counter:<counter params={"id":"42"}>7</counter></page></layout></layout>',
    );
    expect(record).toEqual(["root", "users", "page", "counter"]);
  });

  it("wraps only the pages at an exact layout's path, and matches a page without its optional param", async () => {
    const home = await get(AppModule, "/");
    expect(home.body).toContain('<home title="Home">');
    const users = await get(AppModule, "/users");
    expect(users.body).not.toContain("<home");
    expect(users.body).toContain('params={} data="users:Hello all"');
  });

  it("serializes the route, params, data, layouts, context and slots into the hydration payload", async () => {
    const body = (await get(AppModule, "/users/42")).body;
    const payload = /<script id="__efkit_ui__" type="application\/json">([^<]*)<\/script>/.exec(
      body,
    )!;
    expect(JSON.parse(payload[1]!)).toEqual({
      plan: expect.any(String),
      path: "/users/:id?",
      params: { id: "42" },
      data: "users:Hello 42",
      parents: ["root:data", "users:data"],
      context: { url: "http://localhost/users/42", query: {} },
      slots: { counter: 7 },
    });
  });

  it("carries the browser's files a build registered in the head, after its content and before the payload", async () => {
    registerServerFunctions(
      {},
      {
        scripts: ["/@vite/client", "/entry.js?a=1&b=2"],
        styles: ["/src/assets/a.css"],
      },
    );
    try {
      const head = (await get(AppModule, "/users")).body.split("</head>")[0]!;
      expect(head).toContain(
        "<head>" +
          '<link rel="stylesheet" href="/src/assets/a.css">' +
          '<script type="module" src="/@vite/client"></script>' +
          '<script type="module" src="/entry.js?a=1&amp;b=2"></script>' +
          '<script id="__efkit_ui__"',
      );
    } finally {
      registerServerFunctions({}, { scripts: [], styles: [] });
    }
  });

  it("answers 500 when a page's load() reads a service its module cannot see, or fails", async () => {
    expect((await get(AppModule, "/hidden")).status).toBe(500);
    expect((await get(AppModule, "/fail")).status).toBe(500);
  });

  it("answers 404 outside the pages", async () => {
    expect((await get(AppModule, "/nowhere")).status).toBe(404);
    const response = await get(AppModule, "/nothing/here", html);
    expect(response.status).toBe(404);
    expect(response.body).not.toContain("not-found");
  });

  it("fails startup when nothing provides a runtime", async () => {
    await expect(get(NoRenderer, "/")).rejects.toThrow("Missing provider: efkit/ui/UiPlatform");
  });

  it("rejects a route that is neither a page, a layout nor a slot, and slot names that are not names", () => {
    class Plain {}
    expect(() => UseUi("/", { routes: [Plain] })(class {})).toThrow(
      "must be marked with @Page(), @Layout() or @Slot()",
    );
    expect(() => Page(PageComponent, { path: "/x", slots: [""] })(class {})).toThrow(
      "non-empty slot names",
    );
    expect(() => Layout(RootLayoutComponent, { path: "/x", slots: ["a", "a"] })(class {})).toThrow(
      'lists the slot "a" twice',
    );
    expect(() => Slot(SlotComponent, "")(class {})).toThrow("non-empty name");
    expect(() => Layout(RootLayoutComponent, "/x/:id")(class {})).toThrow("static absolute path");
  });

  describe("static slot()", () => {
    it("returns the name of a @Slot class and of a page with asSlot, and is absent from other pages", () => {
      @Slot(SlotComponent, "stats")
      class StatsSlot {
        declare static slot: () => string;
      }
      @Page(PageComponent, { path: "/:id", asSlot: "details" })
      class DetailPage {
        declare static slot: () => string;
      }
      @Page(PageComponent, "/plain")
      class PlainPage {}
      expect(StatsSlot.slot()).toBe("stats");
      expect(DetailPage.slot()).toBe("details");
      expect(Object.hasOwn(PlainPage, "slot")).toBe(false);
    });

    it("rejects a class that already has its own static slot", () => {
      class Taken {
        static slot() {
          return "mine";
        }
      }
      expect(() => Slot(SlotComponent, "a")(Taken)).toThrow("Taken already has a static slot");
      expect(() => Page(PageComponent, { path: "/x", asSlot: "a" })(Taken)).toThrow(
        "already has a static slot",
      );
    });

    it("accepts behind: shown only on a slot page", () => {
      class Plain {}
      class Odd {}
      expect(() => Page(PageComponent, { path: "/x", behind: "shown" })(Plain)).toThrow(
        '@Page behind must be "shown", on a page declared asSlot',
      );
      expect(() =>
        Page(PageComponent, { path: "/x", asSlot: "a", behind: "other" as never })(Odd),
      ).toThrow('@Page behind must be "shown"');
    });
  });

  describe("error pages", () => {
    it("write the page of a status inside the layouts above the request's path", async () => {
      const root = await get(ErrorsApp, "/nothing/here", html);
      expect(root.status).toBe(404);
      expect(root.body).toContain('<layout title="Efkit" data="root:data">');
      expect(root.body).toContain('<not-found status="404" path="http://localhost/nothing/here"/>');
      const section = await get(ErrorsApp, "/users/a/b", html);
      expect(section.status).toBe(404);
      expect(section.body).toContain('<layout title="Users" data="users:data">');
    });

    it("leave a request that does not ask for HTML, and a server action, with the plain response", async () => {
      const data = await get(ErrorsApp, "/nothing/here", { accept: "application/json" });
      expect(data.status).toBe(404);
      expect(data.body).not.toContain("not-found");
      const action = await get(ErrorsApp, "/_$_efkit_ui_$_/actions/aaaaaaaa", html);
      expect(action.body).not.toContain("not-found");
    });

    it("answer a failure with the most specific page, and a failure nothing names with the catch-all", async () => {
      const failed = await get(ErrorsApp, "/fail", html);
      expect(failed.status).toBe(500);
      expect(failed.body).toContain('<unexpected status="500"');
      expect(failed.body).not.toContain("load failed");
      const teapot = await get(ErrorsApp, "/teapot", html);
      expect(teapot.status).toBe(418);
      expect(teapot.body).toContain('<teapot status="418"');
    });

    it("render alone when a layout above the request cannot load", async () => {
      const response = await get(ErrorsApp, "/broken/x", html);
      expect(response.status).toBe(404);
      expect(response.body).toContain('<not-found status="404"');
      expect(response.body).not.toContain("<broken>");
    });

    it("reject a matcher that is not a status, a class of statuses, or an error class", () => {
      expect(() => ErrorPage(errorPage("x"), 200)).toThrow("400 to 599");
      expect(() => ErrorPage(errorPage("x"), "3xx" as never)).toThrow("4xx");
      expect(() => ErrorPage(errorPage("x"), 404, { status: 200 })).toThrow("400 to 599");
    });
  });
});

/** A route whose params and search are typed by Schemas, as the application declares it. */
const AppRoute = Route.union({
  Item: Route.make("/items/:id", {
    params: { id: Schema.Number },
    search: {
      page: Schema.Number.pipe(Schema.withDecodingDefaultKey(Effect.succeed(1))),
      tab: Schema.optional(Schema.String),
    },
  }),
});

type ItemProps = PageRouteProps<typeof AppRoute.routes.Item, string>;

function ItemComponent({ params, search, data }: ItemProps) {
  return `<item id="${typeof params.id}:${params.id}" page="${typeof search.page}:${search.page}" tab="${search.tab}" data="${data}"/>`;
}

@Page(ItemComponent, AppRoute.routes.Item)
class ItemPage implements PageHandler<string> {
  *handle({ input }: EventContext<PageInput>) {
    return `${typeof input.params.id}:${input.params.id}/${JSON.stringify(input.search)}`;
  }
}

@Module()
@UseModule(StubRendererModule)
@UseUi("/", { routes: [ItemPage] })
class TypedApp {}

describe("a page declared with an effect/ui Route", () => {
  it("receives the params and the query as its Schemas decode them, and load() reads the same", async () => {
    const response = await get(TypedApp, "/items/7?tab=posts&page=3", html);
    expect(response.status).toBe(200);
    expect(response.body).toContain('<item id="number:7" page="number:3" tab="posts"');
    expect(response.body).toContain('data="number:7/{"page":3,"tab":"posts"}"');
    // The payload carries the decoded values, so the browser needs no Schema to read them.
    expect(response.body).toContain('"params":{"id":7}');
    expect(response.body).toContain('"search":{"page":3,"tab":"posts"}');
  });

  it("fills a default for an absent search field and leaves an optional one out", async () => {
    const response = await get(TypedApp, "/items/7", html);
    expect(response.body).toContain('page="number:1" tab="undefined"');
  });

  it("answers a param its Schema cannot decode as a page that does not exist", async () => {
    const response = await get(TypedApp, "/items/abc", html);
    expect(response.status).toBe(404);
    expect(response.body).not.toContain("<item");
  });
});

describe("the document's language", () => {
  const app = (platform: UiPlatformContract) => {
    @Module({ visibility: "global" })
    @UseLayer(UiPlatform, platform)
    class Platform {}
    @Module()
    @UseModule(Platform)
    @UseUi("/", { routes: [ItemPage] })
    class LangApp {}
    return LangApp;
  };

  it("is written on <html>, escaped, around a page rendered whole or streamed", async () => {
    const whole = await get(app({ ...stubRenderer, lang: 'en"&' }), "/items/7", html);
    expect(whole.body).toMatch(/^<!doctype html><html lang="en&quot;&amp;"><head>/);
    const streamed = await get(
      app({
        lang: "vi",
        render: (view, signal) => stubRenderer.render(view, signal),
        stream: async (_view, template) => ({
          body: new Blob([template.before, template.between, template.after]).stream(),
        }),
      }),
      "/items/7",
      html,
    );
    expect(streamed.body).toMatch(/^<!doctype html><html lang="vi"><head>/);
  });
});

function HeadComponent({ data }: PageProps<string>) {
  return `<p>${data}</p>`;
}

@Page(HeadComponent, {
  path: "/head",
  head: ({ data }) => ({
    title: `${data} <1>`,
    meta: [{ property: "og:title", content: data }],
    links: [{ rel: "canonical", href: "/head?a=1&b=2" }],
  }),
})
class HeadPage implements PageHandler<string> {
  *handle() {
    return 'Tom & "Jerry"';
  }
}

describe("a page's head", () => {
  const app = (platform: UiPlatformContract) => {
    @Module({ visibility: "global" })
    @UseLayer(UiPlatform, platform)
    class Platform {}
    @Module()
    @UseModule(Platform)
    @UseUi("/", { routes: [HeadPage] })
    class HeadApp {}
    return HeadApp;
  };
  const tags =
    "<title data-efkit-head>Tom &amp; &quot;Jerry&quot; &lt;1&gt;</title>" +
    '<meta data-efkit-head property="og:title" content="Tom &amp; &quot;Jerry&quot;">' +
    '<link data-efkit-head rel="canonical" href="/head?a=1&amp;b=2"><script id=';

  it("is written from the page's props, escaped, before the payload of a page rendered whole or streamed", async () => {
    const whole = await get(app(stubRenderer), "/head", html);
    expect(whole.body.split("</head>")[0]).toContain(tags);
    const streamed = await get(
      app({
        render: (view, signal) => stubRenderer.render(view, signal),
        stream: async (_view, template) => ({
          body: new Blob([template.before, template.payloadScript, template.between]).stream(),
        }),
      }),
      "/head",
      html,
    );
    expect(streamed.body).toContain(tags);
  });
});

describe("the routes @UseUi takes", () => {
  it("are the pages and layouts a file's namespace exports, and the rest of its exports are ignored", async () => {
    // What `import * as pages from "./pages"` is: the exports of a file.
    const namespace = { ItemPage, label: "not a module", helper: () => 1, Plain: class {} };
    @Module()
    @UseModule(StubRendererModule)
    @UseUi("/", { routes: [namespace] })
    class NamespaceApp {}
    const response = await get(NamespaceApp, "/items/7", html);
    expect(response.status).toBe(200);
    expect(response.body).toContain('<item id="number:7"');
  });

  it("are served with the headers @UseUi passes to their UseHttp", async () => {
    @Module()
    @UseModule(StubRendererModule)
    @UseUi("/", { routes: [ItemPage], headers: { "X-Frame-Options": "SAMEORIGIN" } })
    class FramedApp {}
    const page = await get(FramedApp, "/items/7", html);
    expect(page.status).toBe(200);
    expect(page.headers["x-frame-options"]).toBe("SAMEORIGIN");
    expect((await get(FramedApp, "/missing", html)).headers["x-frame-options"]).toBeUndefined();
  });

  it("given as a glob or a RegExp need the Vite plugin, which lists the files", () => {
    expect(() => UseUi("/", { routes: "./pages/*.ts" })(class {} as never)).toThrow("Vite plugin");
    expect(() => UseUi("/", { routes: /\.pages\.ts$/ })(class {} as never)).toThrow("Vite plugin");
  });
});
