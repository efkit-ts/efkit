import type { ModuleContext } from "@efkit/core";
import type { Renderer } from "@efkit/renderer";
import type { Component } from "@kitajs/html";
import { createApplication } from "@efkit/app";
import { createToken, Module, UseLayer } from "@efkit/core";
import { UseRenderer } from "@efkit/renderer";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import {
  Body,
  Button,
  Head,
  Heading,
  Hr,
  Html,
  Img,
  Link,
  Preview,
  Row,
  Column,
  Text,
} from "../src/email/index.js";
import { JsxRenderer, jsxRenderer, renderPlain } from "../src/index.js";

type Props = { name: string };

function Greeting({ name }: Props) {
  return <p class="greeting">Hello {name}</p>;
}

async function AsyncGreeting({ name }: Props) {
  return <p>{Promise.resolve(name)}</p>;
}

describe("JsxRenderer", () => {
  it("renders components with props, evaluated children and asynchronous children", async () => {
    const renderer = new JsxRenderer();
    expect(await renderer.render(Greeting, { name: "Ada" })).toBe(
      '<p class="greeting">Hello Ada</p>',
    );
    expect(await renderer.render(<Greeting name="Ada" />)).toBe(
      '<p class="greeting">Hello Ada</p>',
    );
    expect(await renderer.render(["a", Promise.resolve("b")])).toBe("ab");
    expect(await renderer.render(AsyncGreeting, { name: "Ada" })).toBe("<p>Ada</p>");
  });

  it("escapes attribute values and leaves text to the author", async () => {
    const renderer = new JsxRenderer();
    expect(await renderer.render(<a href={'https://x.y/?a="1"'} />)).toBe(
      '<a href="https://x.y/?a=&#34;1&#34;"></a>',
    );
    expect(await renderer.render(<p>{"<b>raw</b>"}</p>)).toBe("<p><b>raw</b></p>");
    expect(await renderer.render(<p safe>{"<b>escaped</b>"}</p>)).toBe(
      "<p>&lt;b>escaped&lt;/b></p>",
    );
  });

  it("rejects with the failure of a component it calls", async () => {
    const failure = new Error("template failed");
    function Broken(_props: Props): string {
      throw failure;
    }
    await expect(new JsxRenderer().render(Broken, { name: "Ada" })).rejects.toBe(failure);
  });

  it("registers as a plain service", async () => {
    let resolved: JsxRenderer | undefined;
    @Module()
    @UseLayer(JsxRenderer)
    class Root {
      onStartupStart(context: ModuleContext) {
        resolved = context.get(JsxRenderer);
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(await resolved!.render(Greeting, { name: "Ada" })).toBe(
      '<p class="greeting">Hello Ada</p>',
    );
  });

  it("serves the renderer contract through UseRenderer", async () => {
    const View = createToken<Renderer<Component<Props>, [Props]>>("view-renderer");
    const adapter = jsxRenderer();
    let resolved: Renderer<Component<Props>, [Props]> | undefined;
    @Module()
    @UseRenderer({ token: View, adapter })
    class Root {
      onStartupStart(context: ModuleContext) {
        resolved = context.get(View);
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(await resolved!.render(Greeting, { name: "Ada" })).toBe(
      '<p class="greeting">Hello Ada</p>',
    );
    expect(adapter.token).toBeDefined();
  });

  it("reports missing and invalid selected adapters", async () => {
    const View = createToken<Renderer<string>>("view-renderer");
    const Missing = createToken<JsxRenderer>("missing-renderer");
    @Module()
    @UseRenderer({ token: View, adapter: Missing })
    class MissingAdapter {}
    await expect(Effect.runPromise(createApplication(MissingAdapter))).rejects.toThrow();

    @Module()
    @UseLayer(Missing, {} as JsxRenderer)
    @UseRenderer({ token: View, adapter: Missing })
    class InvalidAdapter {}
    await expect(Effect.runPromise(createApplication(InvalidAdapter))).rejects.toThrow(
      "Renderer adapter must provide render",
    );
  });

  it("uses an independently provided renderer through the same contract", async () => {
    const View = createToken<Renderer<Component<Props>, [Props]>>("view-renderer");
    const Custom = createToken<JsxRenderer>("custom-renderer");
    let resolved: Renderer<Component<Props>, [Props]> | undefined;
    @Module()
    @UseLayer(Custom, new JsxRenderer())
    @UseRenderer({ token: View, adapter: Custom })
    class Root {
      onStartupStart(context: ModuleContext) {
        resolved = context.get(View);
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(await resolved!.render(Greeting, { name: "Ada" })).toBe(
      '<p class="greeting">Hello Ada</p>',
    );
  });
});

describe("renderPlain", () => {
  it("keeps the text a reader sees and leaves out what is not read", async () => {
    const text = await renderPlain(
      () => (
        <Html>
          <Head>
            <title>Subject</title>
          </Head>
          <Body>
            <Preview>Preview text</Preview>
            <Heading as="h2">Welcome Ada</Heading>
            <Text>
              Confirm your email. <Link href="https://example.com">Our site</Link>{" "}
              <Link href="https://example.com/long">https://example.com/long</Link>
            </Text>
            <Button href="https://example.com/confirm">Confirm</Button>
            <Hr />
            <Img src="https://example.com/a.png" alt="A logo" />
            <Row>
              <Column>Left</Column>
              <Column>Right</Column>
            </Row>
            <p data-skip-in-text="true">Unsubscribe settings</p>
          </Body>
        </Html>
      ),
      {},
    );
    expect(text).toBe(
      [
        "WELCOME ADA",
        "",
        "Confirm your email. Our site https://example.com https://example.com/long",
        "",
        "Confirm https://example.com/confirm",
        "",
        "-".repeat(40),
        "",
        "Left",
        "Right",
      ].join("\n"),
    );
  });

  it("takes the options of html-to-text on top of its own selectors", async () => {
    const options = { selectors: [{ selector: "h2", options: { uppercase: false } }] };
    expect(await renderPlain(() => <h2>Title</h2>, {}, options)).toBe("Title");
    expect(await renderPlain(() => <a href="https://example.com">Site</a>, {}, options)).toBe(
      "Site https://example.com",
    );
    expect(await renderPlain(Greeting, { name: "Ada" })).toBe("Hello Ada");
  });
});
