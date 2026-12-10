---
title: React renderer
description: Render regular React components to server HTML.
---

`@efkit/renderer-react` renders React elements or components with props through
React's server renderer. `ReactRenderer.render` returns a `Promise<string>` and
propagates rendering failures. Install the package with `react` and `react-dom`.

```ts
import { Module, serviceKey, UseLayer } from "@efkit/core";
import { ReactRenderer } from "@efkit/renderer-react";
import { createElement } from "react";

function Greeting({ name }: { name: string }) {
  return createElement("p", null, `Hello ${name}`);
}

class Views {
  *greeting(name: string) {
    const renderer = yield* serviceKey(ReactRenderer);
    return renderer.render(Greeting, { name });
  }
}

@Module()
@UseLayer(ReactRenderer)
@UseLayer(Views)
class ViewsModule {}
```

Plain rendering is the default. React escapes text and attributes, but
raw HTML passed through `dangerouslySetInnerHTML` needs special care.
Rendering uses `renderToStaticMarkup`: the output is HTML for the server to
send, and suspended components render their fallback.

## Configure rendering and sanitization

Replace `UseLayer(ReactRenderer)` with `UseReactRenderer(...)` to configure the
same injectable service. For example, give generated IDs a prefix and sanitize
the rendered HTML with a host-provided DOMPurify-compatible window:

```ts
import type { WindowLike } from "dompurify";
import { Module, UseLayer } from "@efkit/core";
import { UseReactRenderer } from "@efkit/renderer-react";

function viewsModule(window: WindowLike) {
  @Module()
  @UseReactRenderer({
    render: { identifierPrefix: "orders-" },
    sanitize: { window, policy: { ALLOWED_TAGS: ["p", "strong"], ALLOWED_ATTR: [] } },
  })
  @UseLayer(Views)
  class SanitizedViewsModule {}
  return SanitizedViewsModule;
}
```

The host creates and owns the DOM window. Keep its DOM implementation and
DOMPurify up to date; sanitization runs after rendering, so do not append
untrusted HTML afterward. `UseReactRenderer` and `reactRenderer` also accept
an options generator that reads module-visible settings. Use
`reactRenderer(...)` with [`UseRenderer`](/extensions/renderer/) when registering
under your own renderer token.

See the [`@efkit/renderer-react` reference](/api/renderer-react/) and the
[renderer contract](/extensions/renderer/).
