import type { ModuleContext } from "@efkit/core";
import type { Renderer } from "@efkit/renderer";
import type { Component } from "@kitajs/html";
import { NodeServices } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { createToken, Module, serviceKey, UseLayer } from "@efkit/core";
import { UseRenderer } from "@efkit/renderer";
import { Effect } from "effect";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  Body,
  Button,
  Column,
  EmailRenderer,
  Font,
  Head,
  Heading,
  Hr,
  Html,
  Img,
  Link,
  Preview,
  Row,
  Section,
  Text,
  UseEmailRenderer,
  emailRenderer,
} from "../src/email/index.js";

type WelcomeProps = { name: string; url: string };

function Welcome({ name, url }: WelcomeProps) {
  return (
    <Html>
      <Head />
      <Body>
        <Section class="p-4">
          <Text safe>Welcome {name}</Text>
          <Button href={url} class="rounded bg-indigo-600 px-4 py-2 text-white">
            Confirm
          </Button>
        </Section>
      </Body>
    </Html>
  );
}

function Tagline({ name }: WelcomeProps) {
  return (
    <Html>
      <Head />
      <Body>
        <Text class="text-brand">{name}</Text>
      </Body>
    </Html>
  );
}

const brand =
  "@theme { --color-brand: #7c3aed; } .notice { border-left: 4px solid var(--color-brand); font-family: serif; }";
const branded =
  '<html><head></head><body><p class="text-brand font-bold"><span class="notice">Brand</span></p></body></html>';

/** Writes `css` to a file in a directory of its own, and removes the directory afterwards. */
async function withStylesheet<T>(css: string, test: (cssFile: string) => Promise<T>): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), "efkit-email-"));
  try {
    const cssFile = join(directory, "theme.css");
    await writeFile(cssFile, css);
    return await test(cssFile);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** Runs an application on the Node platform, whose file system reads a stylesheet. */
const run = (Root: new () => unknown): Promise<void> =>
  Effect.runPromise(Effect.provide(createApplication(Root), NodeServices.layer));

const document = (body: string) =>
  `<!doctype html><html lang="en" dir="ltr"><head><meta http-equiv="Content-Type" content="text/html; charset=UTF-8"/><meta name="x-apple-disable-message-reformatting"/></head><body class="efkit-body" lang="en" dir="ltr" style="margin: 0; padding: 0">${body}</body></html>`;

const table =
  '<table align="center" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation">';

describe("email components", () => {
  it("render markup with the Tailwind classes resolved into style attributes", async () => {
    expect(
      await new EmailRenderer().render(Welcome, { name: "Ada", url: "https://example.com" }),
    ).toBe(
      document(
        `${table}<tbody><tr><td class="p-4" style="padding: 16px"><p class="efkit-text" style="margin-top: 16px; margin-bottom: 16px; font-size: 14px; line-height: 20px">Welcome Ada</p><a href="https://example.com" class="efkit-button rounded bg-indigo-600 px-4 py-2 text-white" target="_blank" style="max-width: 100%; line-height: 1; text-decoration-line: none; display: inline-block; border-radius: 4px; background-color: #4f39f6; padding-left: 16px; padding-right: 16px; padding-top: 8px; padding-bottom: 8px; color: #fff">Confirm</a></td></tr></tbody></table>`,
      ),
    );
  });

  it("keep every attribute and class the caller passes", async () => {
    const html = await new EmailRenderer().render(
      () => (
        <Html lang="nl">
          <Head>
            <title>Subject</title>
          </Head>
          <Body dir="rtl" class="p-2">
            <Heading as="h3" id="title" class="mt-0">
              Title
            </Heading>
            <Link href="https://example.com" target="_self">
              Site
            </Link>
            <Img src="https://example.com/a.png" width={120} height={60} alt="Logo" />
            <Hr />
            <Row>
              <Column class="w-1/2 pr-2">Left</Column>
              <Column class="w-1/2 pl-2">Right</Column>
            </Row>
          </Body>
        </Html>
      ),
      {},
    );
    expect(html).toBe(
      '<!doctype html><html lang="nl" dir="ltr"><head><meta http-equiv="Content-Type" content="text/html; charset=UTF-8"/><meta name="x-apple-disable-message-reformatting"/><title>Subject</title></head><body class="efkit-body p-2" lang="en" dir="rtl" style="margin: 0; padding: 8px"><h3 id="title" class="efkit-heading efkit-heading-3 mt-0" style="margin: 0; font-weight: 700; font-size: 18px; line-height: 28px; margin-top: 0">Title</h3><a href="https://example.com" class="efkit-link" target="_self" style="color: #2b7fff; text-decoration-line: none">Site</a><img src="https://example.com/a.png" width="120" height="60" class="efkit-img" alt="Logo" style="border-style: solid; border-width: 0; outline: none; max-width: 100%; display: block"/><hr class="efkit-hr" style="border-top-style: solid; border-color: #e5e7eb; border-top-width: 1px; width: 100%; margin-top: 20px; margin-bottom: 20px"/><table align="center" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation"><tbody class="w-full" style="width: 100%"><tr class="w-full" style="width: 100%"><td class="w-1/2 pr-2" style="width: 50%; padding-right: 8px">Left</td><td class="w-1/2 pl-2" style="width: 50%; padding-left: 8px">Right</td></tr></tbody></table></body></html>',
    );
  });

  it("escape the preview text and pad it for clients that show it", async () => {
    const html = await new EmailRenderer().render(
      () => (
        <Html>
          <Head />
          <Body>
            <Preview>{["<Order> #1", " shipped"]}</Preview>
          </Body>
        </Html>
      ),
      {},
    );
    const start = html.indexOf("<body");
    const end = html.indexOf("<div>", start);
    expect(html.slice(0, start)).toBe(
      '<!doctype html><html lang="en" dir="ltr"><head><meta http-equiv="Content-Type" content="text/html; charset=UTF-8"/><meta name="x-apple-disable-message-reformatting"/></head>',
    );
    expect(html.slice(start, end)).toBe(
      '<body class="efkit-body" lang="en" dir="ltr" style="margin: 0; padding: 0"><title>&lt;Order> #1 shipped</title><div data-skip-in-text="true" class="efkit-preview" style="opacity: 0; max-width: 0; max-height: 0; line-height: 1; display: none; overflow: hidden">&lt;Order> #1 shipped',
    );
    const padding = "\xa0\u200C\u200B\u200D\uFEFF".repeat(200 - "<Order> #1 shipped".length);
    expect(html.slice(end)).toBe(`<div>${padding}</div></div></body></html>`);
  });

  it("declare a font inside the head", async () => {
    const html = await new EmailRenderer().render(
      () => (
        <Html>
          <Head>
            <Font
              fontFamily="Inter"
              fallbackFontFamily={["Helvetica", "Verdana"]}
              webFont={{ url: "https://example.com/inter.woff2", format: "woff2" }}
            />
          </Head>
          <Body />
        </Html>
      ),
      {},
    );
    expect(html).toContain(
      "<style>@font-face{font-family:'Inter';font-style:normal;font-weight:400;mso-font-alt:'Helvetica';src:url(https://example.com/inter.woff2) format('woff2');}*{font-family:'Inter',Helvetica,Verdana;}</style></head>",
    );
  });
});

describe("EmailRenderer", () => {
  const render = (body: string, options?: ConstructorParameters<typeof EmailRenderer>[0]) =>
    new EmailRenderer(options).render(() => body, {});

  it("let utilities replace the component defaults and keep the element's own style last", async () => {
    const html = await new EmailRenderer().render(
      () => (
        <Html>
          <Head />
          <Body>
            <Text class="my-0 text-lg" style="color: blue; margin-top: 1px" />
          </Body>
        </Html>
      ),
      {},
    );
    expect(html).toContain(
      'style="margin-bottom: 0; font-size: 18px; line-height: 28px; color: blue; margin-top: 1px"',
    );
  });

  it("keep an important utility above the element's own style", async () => {
    const html = await render(
      '<html><head></head><body><p class="text-blue-500 !text-red-500" style="color: blue">x</p></body></html>',
    );
    expect(html).toContain('style="color: #fb2c36 !important; color: blue"');
  });

  it("move variants into a style element at the end of the head", async () => {
    const html = await render(
      '<html><head><title>T</title></head><body><p class="hidden p-4 sm:block max-sm:text-center hover:underline">x</p><img class="mx-auto w-32"/></body></html>',
    );
    expect(html).toContain(
      "<style>@media (hover:hover){.hover\\:underline:hover{text-decoration-line:underline}}@media (max-width:640px){.max-sm\\:text-center{text-align:center}}@media (min-width:640px){.sm\\:block{display:block}}</style></head>",
    );
    expect(html).toContain(
      '<p class="hidden p-4 sm:block max-sm:text-center hover:underline" style="display: none; padding: 16px">',
    );
    expect(html).toContain(
      '<img class="mx-auto w-32" style="margin-left: auto; margin-right: auto; width: 128px"/>',
    );
    expect(html).not.toContain("@layer");
  });

  it("need no style element when every declaration moves into an attribute", async () => {
    const html = await new EmailRenderer().render(Welcome, { name: "Ada", url: "https://x.y" });
    expect(html).not.toContain("<style");
  });

  it("reject a document without a head when styles must stay", async () => {
    await expect(render('<p class="sm:block">x</p>')).rejects.toThrow(
      "Email styles need a <head> element, which these selectors use: .sm\\:block",
    );
  });

  it("extend the theme and the stylesheet with CSS", async () => {
    const html = await render(branded, brand);
    expect(html).toContain('style="font-weight: 700; color: #7c3aed"');
    expect(html).toContain('style="border-left: 4px solid #7c3aed; font-family: serif"');
  });

  it("append the CSS file the options name when the renderer is acquired", async () => {
    await withStylesheet(brand, async (cssFile) => {
      let resolved: EmailRenderer | undefined;
      @Module()
      @UseEmailRenderer({ cssFile })
      class Root {
        onStartupStart(context: ModuleContext) {
          resolved = context.get(EmailRenderer);
        }
      }
      await run(Root);
      expect(await resolved!.render(() => branded, {})).toContain("color: #7c3aed");
    });
  });

  it("fail startup when the CSS file does not exist", async () => {
    @Module()
    @UseEmailRenderer({ cssFile: join(tmpdir(), "efkit-missing-stylesheet.css") })
    class Root {}
    await expect(run(Root)).rejects.toThrow("efkit-missing-stylesheet.css");
  });

  it("name the platform layer a CSS file needs when the host provides none", async () => {
    await withStylesheet(brand, async (cssFile) => {
      @Module()
      @UseEmailRenderer({ cssFile })
      class Root {}
      await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
        "The email renderer reads cssFile through Effect's FileSystem: provide NodeServices.layer",
      );
    });
  });

  it("resolve the internal properties Tailwind registers", async () => {
    const html = await render(
      '<html><head></head><body><p class="border-2 border-dashed leading-6 shadow">x</p></body></html>',
    );
    expect(html).toContain(
      'style="border-width: 2px; border-style: dashed; line-height: 24px; box-shadow: 0 0 #0000, 0 0 #0000, 0 0 #0000, 0 0 #0000, 0 1px 3px 0 #0000001a, 0 1px 2px -1px #0000001a"',
    );
  });

  it("register as a service", async () => {
    let resolved: EmailRenderer | undefined;
    @Module()
    @UseEmailRenderer()
    class Root {
      onStartupStart(context: ModuleContext) {
        resolved = context.get(EmailRenderer);
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(await resolved!.render(Welcome, { name: "Ada", url: "https://x.y" })).toContain(
      "background-color: #4f39f6",
    );
  });

  it("serve the renderer contract through UseRenderer with resolved options", async () => {
    await withStylesheet("@theme { --color-brand: #0ea5e9; }", async (cssFile) => {
      const Sheet = createToken<string>("brand-stylesheet");
      const Mail = createToken<Renderer<Component<WelcomeProps>, [WelcomeProps]>>("email-renderer");
      // The generator reads the path of the stylesheet where the renderer is acquired.
      const adapter = emailRenderer(function* () {
        return { cssFile: yield* serviceKey(Sheet) };
      });
      let resolved: Renderer<Component<WelcomeProps>, [WelcomeProps]> | undefined;
      @Module()
      @UseLayer(Sheet, cssFile)
      @UseRenderer({ token: Mail, adapter })
      class Root {
        onStartupStart(context: ModuleContext) {
          resolved = context.get(Mail);
        }
      }
      await run(Root);
      expect(await resolved!.render(Welcome, { name: "Ada", url: "https://x.y" })).toContain(
        "background-color: #4f39f6",
      );
      expect(await resolved!.render(Tagline, { name: "Ada", url: "https://x.y" })).toContain(
        'style="margin-top: 16px; margin-bottom: 16px; font-size: 14px; line-height: 20px; color: #0ea5e9"',
      );
    });
  });
});
