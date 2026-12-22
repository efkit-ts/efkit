import { expect, it } from "vitest";
import { Body, EmailRenderer, Head, Html, Preview } from "../src/email/index.js";
import { compileCss } from "../src/email/lib/compile-css.js";
import { JsxRenderer } from "../src/index.js";

// Kita escapes with `Bun.escapeHTML` on Bun, which also escapes `>` and spells entities differently.
const entities: Record<string, string> = {
  "&lt;": "<",
  "&gt;": ">",
  "&amp;": "&",
  "&quot;": '"',
  "&#34;": '"',
  "&#39;": "'",
  "&#x27;": "'",
};
const entity = /&(?:lt|gt|amp|quot|#34|#39|#x27);/g;
const decode = (html: string) => html.replace(entity, (found) => entities[found]!);

it("escapes attribute values and leaves text to the author", async () => {
  const renderer = new JsxRenderer();
  expect(await renderer.render(<a href={'https://x.y/?a="1"'} />)).toBe(
    '<a href="https://x.y/?a=&#34;1&#34;"></a>',
  );
  expect(await renderer.render(<p>{"<b>raw</b>"}</p>)).toBe("<p><b>raw</b></p>");
  const text = `<script>alert("x" & 'y')</script>`;
  const html = await renderer.render(<p safe>{text}</p>);
  const escaped = html.slice("<p>".length, -"</p>".length);
  expect(html).toBe(`<p>${escaped}</p>`);
  expect(escaped).not.toMatch(/[<"']/);
  expect(escaped.replace(entity, "")).not.toContain("&");
  expect(decode(escaped)).toBe(text);
});

it("escapes the preview text and pads it for clients that show it", async () => {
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
  expect(html.slice(start, end).replaceAll("&gt;", ">")).toBe(
    '<body class="efkit-body" lang="en" dir="ltr" style="margin: 0; padding: 0"><title>&lt;Order> #1 shipped</title><div data-skip-in-text="true" class="efkit-preview" style="opacity: 0; max-width: 0; max-height: 0; line-height: 1; display: none; overflow: hidden">&lt;Order> #1 shipped',
  );
  const padding = "\xa0\u200C\u200B\u200D\uFEFF".repeat(200 - "<Order> #1 shipped".length);
  expect(html.slice(end)).toBe(`<div>${padding}</div></div></body></html>`);
});

it("compiles the email stylesheet from the Tailwind that @tailwindcss/node resolves", async () => {
  const build = await compileCss("@theme { --color-brand: #7c3aed; }");
  const css = build(["p-4", "text-brand"]);
  expect(css).toContain(".p-4");
  expect(css).toContain("#7c3aed");
});
