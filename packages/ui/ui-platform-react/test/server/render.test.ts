import type { Environment, UiComponent, UiStreamTemplate, UiView } from "@efkit/ui-platform";
import { describe, expect, it } from "vitest";
import { reactUiPlatform } from "../../src/services/react-renderer.js";
import { Detail, Dialog, DialogShell, ListHost } from "../fixtures/nested.tsx";
import {
  AppLayout,
  Boom,
  EnvironmentName,
  NotFound,
  Titled,
  UserDetail,
  UserLayout,
  UserPage,
  Waiting,
  WaitingBoom,
  WaitingForever,
} from "../fixtures/views.tsx";

const signal = () => new AbortController().signal;

/** An environment that runs nothing, named so a component can tell which one it reads. */
const environment = (name: string) =>
  ({
    name,
    run: (work: () => unknown) => Promise.resolve(work()),
    resolve: () => undefined,
  }) as Environment;

type PageView = NonNullable<UiView["page"]>;
type LayoutView = UiView["layouts"][number];

const context = { url: "http://localhost/", query: {} };

/** A page as the runtime hands it to the renderer. */
function page(
  component: UiComponent,
  props: Record<string, unknown> = {},
  name = "page",
): PageView {
  return {
    component,
    environment: environment(name),
    props: { params: {}, data: undefined, parents: [], context, slots: {}, ...props },
  } as PageView;
}

/** A layout as the runtime hands it to the renderer. */
function layout(
  component: UiComponent,
  props: Record<string, unknown> = {},
  name = "layout",
): LayoutView {
  return {
    component,
    environment: environment(name),
    props: { data: undefined, parents: [], children: undefined, slots: {}, ...props },
  } as LayoutView;
}

const template: UiStreamTemplate = {
  before: "",
  between: "",
  after: "",
  payloadScript: '<script id="__efkit_ui__" type="application/json">{}</script>',
  assets: '<script type="module" src="/entry.js"></script>',
};

const platform = () => reactUiPlatform({ streaming: true });
const read = (body: ReadableStream<Uint8Array>) => new Response(body).text();

describe("render", () => {
  it("renders the layouts outermost first, the page innermost, and a slot in its host", async () => {
    const { body } = await platform().render(
      {
        route: "/users/:id",
        layouts: [
          layout(AppLayout, { data: "shell" }),
          layout(UserLayout, { data: "section", parents: ["shell"] }),
        ],
        page: page(UserPage, {
          params: { id: "7" },
          data: "ada",
          parents: ["shell", "section"],
          context: { url: "http://localhost/users/7?range=week", query: { q: "x" } },
          search: { range: "week" },
          slots: {
            UserDetailSlot: {
              component: UserDetail,
              environment: environment("slot"),
              props: { params: { id: "7" }, data: "detail" },
            },
          },
        }),
      },
      signal(),
    );
    const order = [
      "<h1>Users shell</h1>",
      '<section class="users">',
      '<article class="user">',
      '<p class="id">7</p>',
      '<div class="modal">detail</div>',
    ].map((part) => body.indexOf(part));
    expect(order.every((at) => at !== -1)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(body).toContain("<h3>ada</h3>");
    expect(body).toContain('<p class="query">x</p>');
    expect(body).toContain('<p class="search">week</p>');
  });

  it("puts the head tags a page renders anywhere into the head, and only the page into the body", async () => {
    const { head, body } = await platform().render(
      { layouts: [layout(AppLayout)], page: page(Titled) },
      signal(),
    );
    expect(head).toContain("<title>Dashboard</title>");
    expect(head).toContain('content="stats"');
    expect(head).toContain('href="/favicon.ico"');
    expect(body).toContain('<main class="data">titled</main>');
    expect(body).not.toContain("<title>");
    expect(body).not.toContain("<html");
    expect(body).not.toContain("<body");
  });

  it("gives each level its own environment", async () => {
    const { body } = await platform().render(
      {
        layouts: [layout(EnvironmentName)],
        page: page(EnvironmentName),
      },
      signal(),
    );
    expect(body.indexOf('<p class="environment">layout</p>')).toBeLessThan(
      body.indexOf('<p class="environment">page</p>'),
    );
  });

  it("renders a slot page in the slot of the page behind it, which stays", async () => {
    const { body } = await platform().render(
      {
        layouts: [],
        page: page(ListHost, { data: "rows", params: {} }),
        slotted: { name: "detail", page: page(Detail, { params: { id: "2" }, data: "detail 2" }) },
      },
      signal(),
    );
    expect(body).toContain('<p class="rows">rows</p>');
    expect(body.indexOf('<div class="modal">')).toBeLessThan(
      body.indexOf('<article class="detail">'),
    );
    expect(body).toContain('<span class="detail-data">detail 2</span>');
  });

  it("renders a slot page a layout hosts in that layout's slot", async () => {
    const { body } = await platform().render(
      {
        layouts: [layout(DialogShell)],
        slotted: { name: "dialog", page: page(Dialog, { data: "share it" }), layout: 0 },
      },
      signal(),
    );
    expect(body).toContain('<main class="main"></main>');
    expect(body).toContain('<div class="dialog"><p class="dialog-text">share it');
  });

  it("renders an error page, which has no route, with its status", async () => {
    const { body } = await platform().render(
      {
        layouts: [layout(AppLayout)],
        page: page(NotFound, {
          status: 404,
          context: { url: "http://localhost/nowhere", query: {} },
        }),
      },
      signal(),
    );
    expect(body).toContain("404: nothing here");
    expect(body).toContain("/nowhere");
  });

  it("rejects with the error of a component that fails while the shell is built", async () => {
    await expect(platform().render({ layouts: [], page: page(Boom) }, signal())).rejects.toThrow(
      "boom",
    );
  });

  it("rejects with the error of a component that fails inside a Suspense boundary, before anything is sent", async () => {
    await expect(
      platform().render({ layouts: [], page: page(WaitingBoom) }, signal()),
    ).rejects.toThrow("late boom");
  });
});

describe("stream", () => {
  it("writes the payload script once, before the end of the head, and closes the document last", async () => {
    const { body } = (await platform().stream!(
      { layouts: [], page: page(Waiting) },
      template,
      signal(),
    ))!;
    const html = await read(body);
    expect(html).toContain("<!DOCTYPE html><html><head>");
    expect(html.split(template.payloadScript)).toHaveLength(2);
    expect(html.indexOf(template.payloadScript)).toBeLessThan(html.indexOf("</head>"));
    // The browser's files come first, then the payload: the page finds them when it hydrates.
    expect(html).toContain(`${template.assets}${template.payloadScript}</head>`);
    expect(html.trim().endsWith("</html>")).toBe(true);
    expect(html).toContain('<p class="shell">shell</p>');
    expect(html).toContain('<p class="pending">pending</p>');
    expect(html).toContain('<p class="late">settled</p>');
  });

  it("sends the shell before a suspended component settles", async () => {
    const { body } = (await platform().stream!(
      { layouts: [], page: page(Waiting) },
      template,
      signal(),
    ))!;
    const reader = body.getReader();
    const decoder = new TextDecoder();
    const chunks: string[] = [];
    for (;;) {
      const next = await reader.read();
      if (next.done) {
        break;
      }
      chunks.push(decoder.decode(next.value, { stream: true }));
    }
    const [shell] = chunks;
    expect(shell).toContain(template.payloadScript);
    expect(shell).toContain('<p class="shell">shell</p>');
    expect(shell).not.toContain("settled");
    expect(chunks.join("")).toContain("settled");
  });

  it("writes the document's language on <html>, whole and streamed", async () => {
    const english = reactUiPlatform({ lang: "en", streaming: true });
    const whole = await english.render({ layouts: [], page: page(Titled) }, signal());
    expect(whole.lang).toBe("en");
    const { body } = (await english.stream!(
      { layouts: [], page: page(Titled) },
      template,
      signal(),
    ))!;
    expect(await read(body)).toContain('<!DOCTYPE html><html lang="en"><head>');
  });

  it("reports a shell that fails before any byte, with nothing to write", async () => {
    const { body, error } = (await platform().stream!(
      { layouts: [], page: page(Boom) },
      template,
      signal(),
    ))!;
    expect((error as Error).message).toBe("boom");
    expect(await read(body)).toBe("");
  });

  it("ends the stream when the signal aborts, leaving what is pending to the browser", async () => {
    const abort = new AbortController();
    const { body } = (await platform().stream!(
      { layouts: [], page: page(WaitingForever) },
      template,
      abort.signal,
    ))!;
    abort.abort();
    const html = await read(body);
    expect(html.trim().endsWith("</html>")).toBe(true);
    expect(html).toContain('<p class="pending">pending</p>');
  });

  it("reports a signal that is already aborted as the error of the shell", async () => {
    const abort = new AbortController();
    abort.abort(new Error("gone"));
    const { body, error } = (await platform().stream!(
      { layouts: [], page: page(Waiting) },
      template,
      abort.signal,
    ))!;
    expect((error as Error).message).toBe("gone");
    expect(await read(body)).toBe("");
  });
});
