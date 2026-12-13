---
title: JSX renderer
description: Render Kita JSX components to HTML strings.
---

`@efkit/renderer-jsx` renders components written with
[Kita JSX](https://github.com/kitajs/html) to HTML strings. Install the package
with `@kitajs/html`, and import JSX from it:

```json
{
  "compilerOptions": { "jsx": "react-jsx", "jsxImportSource": "@kitajs/html" }
}
```

`JsxRenderer.render` returns a `Promise<string>`. Pass a component and its
props, or children that JSX already evaluated:

```tsx
import type { Component } from "@kitajs/html";
import { Module, serviceKey, UseLayer } from "@efkit/core";
import { JsxRenderer } from "@efkit/renderer-jsx";

type GreetingProps = { name: string };

const Greeting: Component<GreetingProps> = ({ name }) => <p safe>Hello {name}</p>;

class Views {
  *greeting(name: string) {
    const renderer = yield* serviceKey(JsxRenderer);
    return renderer.render(Greeting, { name });
  }
}

@Module()
@UseLayer(JsxRenderer)
@UseLayer(Views)
class ViewsModule {}
```

A component runs when `render` calls it, so its failure rejects the returned
promise. Attribute values are escaped. Text is not: mark the innermost element
`safe` or wrap the expression in `escapeHtml` or the `e` tag, as `@kitajs/html`
documents.

## Select it through the renderer contract

`jsxRenderer(token?)` returns an adapter definition for
[`UseRenderer`](/extensions/renderer/), for an application that reads its
renderer through its own token:

```tsx
import type { Renderer } from "@efkit/renderer";
import type { Component } from "@kitajs/html";
import { createToken, Module, UseLayer } from "@efkit/core";
import { UseRenderer } from "@efkit/renderer";
import { jsxRenderer } from "@efkit/renderer-jsx";

const ViewRenderer =
  createToken<Renderer<Component<GreetingProps>, [GreetingProps]>>("view-renderer");

@Module()
@UseRenderer({ token: ViewRenderer, adapter: jsxRenderer() })
@UseLayer(Views)
class ViewsModule {}
```

## Render it as plain text

`renderPlain` takes the same input and returns the plain text a reader sees.
It uses [html-to-text](https://github.com/html-to-text/node-html-to-text):
images, titles and elements marked `data-skip-in-text="true"` are left out, a
link shows its address after its text unless they match, and each table cell
starts a line. A third argument passes the library's options; its selectors
are added to these defaults.

```tsx
import { renderPlain } from "@efkit/renderer-jsx";

const text = await renderPlain(Greeting, { name: "Ada" });
```

## Send it as email

[`@efkit/renderer-jsx/email`](/extensions/email/) adds the renderer that writes
Tailwind CSS into `style` attributes, with `Html`, `Body`, `Text`, `Button` and
the other primitives of an email document.

See the [`@efkit/renderer-jsx` reference](/api/renderer-jsx/) and the
[renderer contract](/extensions/renderer/).
