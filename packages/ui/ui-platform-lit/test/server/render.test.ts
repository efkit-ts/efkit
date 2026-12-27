import type { Environment, UiComponent, UiStreamTemplate, UiView } from "@efkit/ui-platform";
import { LitElement, html } from "lit";
import { describe, expect, it } from "vitest";
import { litUiPlatform } from "../../src/services/lit-renderer.js";
import { stream } from "../../src/services/stream.js";

const signal = () => new AbortController().signal;
const environment = (name: string) =>
  ({
    name,
    run: (work: () => unknown) => Promise.resolve(work()),
    resolve: () => undefined,
  }) as Environment & { name: string };
type PageView = NonNullable<UiView["page"]>;
type LayoutView = UiView["layouts"][number];
const context = { url: "http://localhost/", query: {} };
const page = (
  component: UiComponent,
  props: Record<string, unknown> = {},
  name = "page",
): PageView =>
  ({
    component,
    environment: environment(name),
    props: { params: {}, data: undefined, parents: [], context, slots: {}, ...props },
  }) as PageView;
const layout = (
  component: UiComponent,
  props: Record<string, unknown> = {},
  name = "layout",
): LayoutView =>
  ({
    component,
    environment: environment(name),
    props: { data: undefined, parents: [], children: undefined, slots: {}, ...props },
  }) as LayoutView;

function Shell({ children }: { readonly children: unknown }) {
  return html`<meta charset="utf-8" /><title>Bench</title>
    <div class="shell">${children}</div>`;
}
function Home({ data }: { readonly data: number }) {
  return html`<p class="home">Visitors: ${data}</p>`;
}
class Badge extends LitElement {
  static properties = { label: { type: String } };
  declare label: string;
  render() {
    return html`<span class="badge">${this.label}</span>`;
  }
}
customElements.define("efkit-test-badge", Badge);

describe("Lit server render", () => {
  it("renders layouts, page data, slots and moves head tags out of the body", async () => {
    const view: UiView = {
      route: "/",
      layouts: [layout(Shell as never, { data: "shell" })],
      page: page(Home as never, {
        data: 7,
        slots: {
          detail: {
            component: (() => html`<p class="detail">detail</p>`) as never,
            environment: environment("slot"),
            props: { params: {}, data: undefined },
          },
        },
      }),
    };
    const { head, body } = await litUiPlatform().render(view, signal());
    expect(head).toContain("<title>Bench</title>");
    expect(head).toContain('<meta charset="utf-8"');
    expect(body).not.toContain("<title>");
    expect(body).toContain('class="shell"');
    expect(body).toContain("Visitors: <!--lit-part-->7<!--/lit-part-->");
  });

  it("renders LitElement custom elements with property bindings", async () => {
    const view: UiView = {
      layouts: [],
      page: page(Badge as never, { label: "Ada" }),
    };
    const { body } = await litUiPlatform().render(view, signal());
    expect(body).toContain("efkit-test-badge");
    expect(body).toContain('<span class="badge"><!--lit-part-->Ada<!--/lit-part--></span>');
  });

  it("streams the fallback shell before the late region settles", async () => {
    let resolve!: (value: unknown) => void;
    const late = new Promise((value) => {
      resolve = value;
    });
    function Page() {
      return html`<p class="shell">shell</p>
        ${stream(late, html`<p class="pending">pending</p>`)}`;
    }
    const template: UiStreamTemplate = {
      before: "<!doctype html><html><head>",
      between: '</head><body><div id="root">',
      after: "</div></body></html>",
      payloadScript: "<script></script>",
      assets: "",
    };
    const result = await litUiPlatform({ streaming: true }).stream!(
      { layouts: [], page: page(Page as never) },
      template,
      signal(),
    );
    const reader = result.body.getReader();
    const decoder = new TextDecoder();
    const first = decoder.decode((await reader.read()).value);
    expect(first).toContain("pending");
    expect(first).not.toContain('class="late"');
    resolve(html`<p class="late">late</p>`);
    let rest = "";
    for (;;) {
      const next = await reader.read();
      if (next.done) {
        break;
      }
      rest += decoder.decode(next.value);
    }
    expect(rest).toContain("late");
    expect(rest).toContain("</html>");
  });
});
