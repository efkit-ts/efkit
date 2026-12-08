import type { ModuleContext } from "@efkit/core";
import type { Renderer } from "@efkit/renderer";
import type { WindowLike } from "dompurify";
import type { ComponentType, ReactElement } from "react";
import { createApplication } from "@efkit/app";
import { createToken, Module, serviceKey, UseLayer } from "@efkit/core";
import { UseRenderer } from "@efkit/renderer";
import { Effect } from "effect";
import { JSDOM } from "jsdom";
import { createElement, useId } from "react";
import { describe, expect, it } from "vitest";
import { ReactRenderer, reactRenderer, UseReactRenderer } from "../src/index.js";

function Greeting({ name }: { name: string }) {
  return createElement("p", null, `Hello ${name}`);
}

function Email({ name }: { name: string }) {
  return createElement(
    "html",
    null,
    createElement("body", null, createElement("h1", null, `Welcome ${name}`)),
  );
}

function windowForPurify() {
  return new JSDOM("").window as unknown as WindowLike;
}

describe("ReactRenderer", () => {
  it("renders elements and components with props, escaping text but preserving trusted raw HTML", async () => {
    const renderer = new ReactRenderer();
    expect(await renderer.render(createElement(Greeting, { name: "<Ada>" }))).toBe(
      "<p>Hello &lt;Ada&gt;</p>",
    );
    expect(await renderer.render(Greeting, { name: "& Ada" })).toBe("<p>Hello &amp; Ada</p>");
    expect(
      await renderer.render(
        createElement("div", { dangerouslySetInnerHTML: { __html: "<b>trusted</b>" } }),
      ),
    ).toBe("<div><b>trusted</b></div>");
  });

  it("renders email templates as HTML for both input forms", async () => {
    const renderer = new ReactRenderer();
    const element = await renderer.renderEmail(createElement(Email, { name: "<Ada>" }));
    const component = await renderer.renderEmail(Email, { name: "<Ada>" });
    expect(element).toBe(component);
    expect(element).toContain("<!DOCTYPE");
    expect(element).toContain("<h1>Welcome &lt;Ada&gt;</h1>");
  });

  it("sanitizes after rendering according to the policy, including email", async () => {
    const renderer = new ReactRenderer({
      sanitize: {
        window: windowForPurify(),
        policy: { ALLOWED_TAGS: ["p", "b"], ALLOWED_ATTR: [] },
      },
    });
    const unsafe = createElement("p", {
      dangerouslySetInnerHTML: {
        __html: '<b onclick="bad()">safe</b><script>bad()</script><i>text</i>',
      },
    });
    expect(await renderer.render(unsafe)).toBe("<p><b>safe</b>text</p>");
    expect(await renderer.renderEmail(unsafe)).toContain("<p><b>safe</b>text</p>");
    expect(await renderer.renderEmail(unsafe)).not.toContain("<script>");
  });

  it("preserves sanitized email document structure by default", async () => {
    const renderer = new ReactRenderer({ sanitize: { window: windowForPurify() } });
    const document = createElement(
      "html",
      null,
      createElement("head", null, createElement("style", null, "p { color: red }")),
      createElement("body", null, createElement("p", null, "Hello")),
    );
    const html = await renderer.renderEmail(document);
    expect(html).toContain("<head><style>p { color: red }</style></head>");
    expect(html).toContain("<body><p>Hello</p></body>");
    const bodyOnly = new ReactRenderer({
      sanitize: { window: windowForPurify(), policy: { WHOLE_DOCUMENT: false } },
    });
    expect(await bodyOnly.renderEmail(document)).toBe("<p>Hello</p>");
  });

  it("preserves rendering errors and rejects unsupported sanitizer windows", async () => {
    const failure = new Error("template failed");
    function Broken(): ReactElement {
      throw failure;
    }
    const renderer = new ReactRenderer();
    await expect(renderer.render(Broken, {})).rejects.toBe(failure);
    await expect(renderer.renderEmail(Broken, {})).rejects.toBe(failure);
    expect(() => new ReactRenderer({ sanitize: { window: {} as WindowLike } })).toThrow(
      "DOMPurify-supported window",
    );
  });

  it("registers the plain class and the configured shorthand", async () => {
    const Settings = createToken<string>("prefix");
    const seen: ReactRenderer[] = [];
    @Module()
    @UseLayer(ReactRenderer)
    class Plain {
      onStartupStart(context: ModuleContext) {
        seen.push(context.get(ReactRenderer));
      }
    }
    @Module()
    @UseLayer(Settings, "configured")
    @UseReactRenderer(function* () {
      return { render: { identifierPrefix: yield* serviceKey(Settings) } };
    })
    class Configured {
      onStartupStart(context: ModuleContext) {
        seen.push(context.get(ReactRenderer));
      }
    }
    await Effect.runPromise(createApplication(Plain));
    await Effect.runPromise(createApplication(Configured));
    function Id() {
      return createElement("span", { id: useId() });
    }
    const outputs = await Promise.all(seen.map((renderer) => renderer.render(Id, {})));
    expect(outputs).toHaveLength(2);
    expect(outputs.filter((output) => output.includes("configured"))).toHaveLength(1);
  });

  it("resolves lazy adapter options independently in each declaring module", async () => {
    const Settings = createToken<string>("adapter-prefix");
    const View = createToken<Renderer<ReactElement>>("view-renderer");
    const adapter = reactRenderer(function* () {
      return { render: { identifierPrefix: yield* serviceKey(Settings) } };
    });
    const seen: Renderer<ReactElement>[] = [];
    @Module()
    @UseLayer(Settings, "first")
    @UseRenderer({ token: View, adapter })
    class First {
      onStartupStart(context: ModuleContext) {
        seen.push(context.get(View));
      }
    }
    @Module()
    @UseLayer(Settings, "second")
    @UseRenderer({ token: View, adapter })
    class Second {
      onStartupStart(context: ModuleContext) {
        seen.push(context.get(View));
      }
    }
    await Effect.runPromise(createApplication(First));
    await Effect.runPromise(createApplication(Second));
    function Id() {
      return createElement("span", { id: useId() });
    }
    const outputs = await Promise.all(seen.map((renderer) => renderer.render(createElement(Id))));
    expect(outputs).toHaveLength(2);
    expect(outputs.some((output) => output.includes("first"))).toBe(true);
    expect(outputs.some((output) => output.includes("second"))).toBe(true);
    expect(seen[0]).not.toBe(seen[1]);
    expect(await seen[0]!.renderEmail(createElement(Email, { name: "Ada" }))).toContain(
      "<h1>Welcome Ada</h1>",
    );
  });

  it("reports missing and invalid selected adapters", async () => {
    const View = createToken<Renderer<ReactElement>>("view-renderer");
    const Missing = createToken<Renderer<ReactElement>>("missing-renderer");
    @Module()
    @UseRenderer({ token: View, adapter: Missing })
    class MissingAdapter {}
    await expect(Effect.runPromise(createApplication(MissingAdapter))).rejects.toThrow();

    @Module()
    @UseLayer(Missing, {} as Renderer<ReactElement>)
    @UseRenderer({ token: View, adapter: Missing })
    class InvalidAdapter {}
    await expect(Effect.runPromise(createApplication(InvalidAdapter))).rejects.toThrow(
      "Renderer adapter must provide render and renderEmail",
    );
  });

  it("uses an independently provided renderer through the same contract", async () => {
    const View = createToken<Renderer<ReactElement>>("view-renderer");
    const Adapter = createToken<Renderer<ReactElement>>("custom-renderer");
    const custom: Renderer<ReactElement> = {
      render: async () => "page",
      renderEmail: async () => "mail",
    };
    let resolved: Renderer<ReactElement> | undefined;
    @Module()
    @UseLayer(Adapter, custom)
    @UseRenderer({ token: View, adapter: Adapter })
    class Root {
      onStartupStart(context: ModuleContext) {
        resolved = context.get(View);
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(await resolved!.render(createElement("p"))).toBe("page");
    expect(await resolved!.renderEmail(createElement("p"))).toBe("mail");
  });

  it("supports component props through the adapter-neutral renderer contract", async () => {
    type Props = { name: string };
    const View = createToken<Renderer<ComponentType<Props>, [Props]>>("component-renderer");
    let resolved: Renderer<ComponentType<Props>, [Props]> | undefined;
    @Module()
    @UseRenderer({ token: View, adapter: reactRenderer() })
    class Root {
      onStartupStart(context: ModuleContext) {
        resolved = context.get(View);
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(await resolved!.render(Greeting, { name: "Ada" })).toBe("<p>Hello Ada</p>");
    expect(await resolved!.renderEmail(Email, { name: "Ada" })).toContain("<h1>Welcome Ada</h1>");
  });

  it("propagates lazy adapter acquisition errors", async () => {
    const View = createToken<Renderer<ReactElement>>("view-renderer");
    const failure = new Error("options failed");
    const adapter = reactRenderer(function* () {
      yield* Effect.fail(failure);
      return {};
    });
    @Module()
    @UseRenderer({ token: View, adapter })
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toBe(failure);
  });
});
