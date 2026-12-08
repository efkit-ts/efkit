import type { ModuleContext } from "@efkit/core";
import type { Renderer } from "@efkit/renderer";
import type { WindowLike } from "dompurify";
import type { ReactElement } from "react";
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
    expect(await renderer.renderEmail(unsafe)).toBe("<p><b>safe</b>text</p>");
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
      "Renderer adapter must provide render",
    );
  });
});
