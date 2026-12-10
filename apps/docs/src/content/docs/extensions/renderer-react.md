---
title: React renderer
description: Render regular React components to server HTML.
---

`@efkit/renderer-react` renders React elements or components with props through
React's server renderer. `ReactRenderer.render` returns a `Promise<string>` and
propagates rendering failures.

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
`dangerouslySetInnerHTML` remains the application's responsibility.
`UseReactRenderer` and `reactRenderer` accept rendering options and optional
DOMPurify sanitization. The host supplies and owns a DOMPurify-compatible
window.

See the [`@efkit/renderer-react` reference](/api/renderer-react/) and the
[renderer contract](/extensions/renderer/).
