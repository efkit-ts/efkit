---
title: Email components
description: Render an email document with JSX primitives and inlined Tailwind CSS.
---

`@efkit/renderer-jsx/email` renders email documents. Its components are the
primitives of an email: a document, a body, text, a button, a link, and the
tables that lay out a section, a row or a column. Write their utilities with
Tailwind CSS; `EmailRenderer` writes the rules of the classes a document uses
into `style` attributes, which is what mail clients read.

```tsx
import { Module, serviceKey, UseLayer } from "@efkit/core";
import {
  Body,
  Button,
  EmailRenderer,
  Head,
  Heading,
  Html,
  Preview,
  Section,
  Text,
  UseEmailRenderer,
} from "@efkit/renderer-jsx/email";

type WelcomeProps = { name: string; url: string };

function Welcome({ name, url }: WelcomeProps) {
  return (
    <Html>
      <Head />
      <Body class="bg-gray-100 p-4">
        <Preview>Welcome to Acme</Preview>
        <Section class="rounded-lg bg-white p-6">
          <Heading as="h2">Welcome {name}</Heading>
          <Text safe>Confirm your email address to activate your account.</Text>
          <Button href={url} class="rounded bg-indigo-600 px-4 py-2 text-white">
            Confirm email
          </Button>
        </Section>
      </Body>
    </Html>
  );
}

class MailTemplates {
  *welcome(props: WelcomeProps) {
    const renderer = yield* serviceKey(EmailRenderer);
    return renderer.render(Welcome, props);
  }
}

@Module()
@UseEmailRenderer()
@UseLayer(MailTemplates)
class MailModule {}
```

## How styles are written

- A utility replaces a component default for the same property, and the
  `style` attribute an element carries comes last.
- A class whose rule needs a media query or a pseudo-class, such as `sm:block`
  or `hover:underline`, stays in a `<style>` element at the end of `<head>`. A
  document that uses one and has no head fails to render.
- Tailwind's theme uses pixels for spacing, text sizes, radii and breakpoints,
  its colors are written in sRGB, and its box properties in physical directions.
- A document that starts with `<html>` is rendered after `<!doctype html>`.

## Extend the stylesheet

Prefer Tailwind utilities in `className`: they are already in the email
stylesheet and need no setup. Add a CSS file for what utilities cannot express,
such as `@theme` variables, `@utility` classes or component rules.

`UseEmailRenderer` takes a value or a generator, resolved where the provider is
acquired, with one option. `cssFile` names a CSS file that is appended to the
email stylesheet:

```css
/* src/mail/theme.css */
@theme {
  --color-brand: #7c3aed;
}
@layer components {
  .efkit-button {
    border-radius: 0;
  }
}
```

```ts
@Module()
@UseEmailRenderer({ cssFile: "src/mail/theme.css" })
@UseLayer(MailTemplates)
class MailModule {}
```

`text-brand` then sets the color, and every button loses its radius. The
defaults of `Text`, `Heading`, `Link`, `Button`, `Img`, `Hr` and `Preview` live
in the components layer under their `efkit-*` class, so utilities come after
them.

The file is read when the renderer is acquired, through Effect's `FileSystem`.
Provide `NodeServices.layer` in the host, as [local file storage](/capabilities/file-storage/)
does. A path that does not resolve fails startup.

`emailRenderer(options?, token?)` returns the same service as an adapter
definition for [`UseRenderer`](/extensions/renderer/).

## Components

| Component | Element               | Defaults and props                                                          |
| --------- | --------------------- | --------------------------------------------------------------------------- |
| `Html`    | `<html>`              | `lang="en"` and `dir="ltr"` unless set                                      |
| `Head`    | `<head>`              | The UTF-8 charset and Apple Mail's no-reformatting request                  |
| `Body`    | `<body>`              | No margin or padding                                                        |
| `Font`    | `<style>`             | A font family with its fallbacks and an optional web font; place it in Head |
| `Heading` | `<h1>` to `<h6>`      | The `as` tag, bold, no margin, a size per level                             |
| `Text`    | `<p>`                 | 14px text, a 20px line height and a 16px block margin                       |
| `Button`  | `<a>`                 | An inline block without underline and `target="_blank"`                     |
| `Link`    | `<a>`                 | The blue-500 color, no underline and `target="_blank"`                      |
| `Img`     | `<img>`               | A block image without border or outline, an empty `alt`                     |
| `Hr`      | `<hr>`                | A gray-200 top border and a 20px block margin                               |
| `Section` | `<table>`             | A full-width presentation table; the props go to its cell                   |
| `Row`     | `<table>`             | A full-width presentation table for a row of columns                        |
| `Column`  | `<td>`                | The cell of a `Row`                                                         |
| `Preview` | `<title>` and `<div>` | The preview text, cut at 200 characters and padded                          |

Every component passes its remaining props to its element, and joins the
`class` you pass with its own through `clsx`, so arrays and conditions work.
Pass `style` for inline declarations. Render the HTML before creating
a draft in the [SMTP mailer](/extensions/client-mailer/), so that a template
failure sends nothing. Render the same component with
[`renderPlain`](/extensions/renderer-jsx/#render-it-as-plain-text) for the
draft's plain-text alternative: `Preview` carries `data-skip-in-text="true"`,
so it stays out of that text.

See the [`@efkit/renderer-jsx/email` reference](/api/renderer-jsx--email/).
